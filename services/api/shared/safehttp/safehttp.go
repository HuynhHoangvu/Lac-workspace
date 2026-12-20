// Package safehttp builds an HTTP client for calling URLs that users supply (webhooks, automation
// steps) without letting them reach the server's own network. A user-supplied URL is an attack
// path to loopback services, the cloud metadata endpoint (169.254.169.254), and the private
// network behind the load balancer (on Railway: *.railway.internal, which resolve to fd12::/16).
//
// The check runs when the connection is dialled, on the resolved IP, so it also holds for DNS
// names that point at private addresses (including DNS rebinding) and for every redirect hop.
package safehttp

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"time"
)

// AllowPrivateEnv turns the guard off. Only for local development and tests, where the webhook
// receiver is a process on 127.0.0.1. Never set it in production.
const AllowPrivateEnv = "ALLOW_PRIVATE_WEBHOOK_TARGETS"

var cgnat = mustCIDR("100.64.0.0/10")

func mustCIDR(s string) *net.IPNet {
	_, n, err := net.ParseCIDR(s)
	if err != nil {
		panic(err)
	}
	return n
}

// Blocked reports whether ip is an address a user-supplied URL must not reach.
func Blocked(ip net.IP) bool {
	if v4 := ip.To4(); v4 != nil {
		ip = v4 // also covers IPv4-mapped IPv6 such as ::ffff:127.0.0.1
	}
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() ||
		ip.IsMulticast() || ip.IsUnspecified() || cgnat.Contains(ip) || ip.Equal(net.IPv4bcast)
}

var errBlocked = errors.New("destination address is not allowed")

// Client returns a client whose connections can only go to public addresses.
func Client(timeout time.Duration) *http.Client {
	d := &net.Dialer{Timeout: 10 * time.Second}
	tr := &http.Transport{
		Proxy:               nil, // never route through an environment proxy that could reach inside
		TLSHandshakeTimeout: 10 * time.Second,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			if os.Getenv(AllowPrivateEnv) == "true" {
				return d.DialContext(ctx, network, addr)
			}
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
			if err != nil {
				return nil, err
			}
			if len(ips) == 0 {
				return nil, fmt.Errorf("no address for %s", host)
			}
			for _, ip := range ips {
				if Blocked(ip.IP) {
					return nil, fmt.Errorf("%w: %s resolves to %s", errBlocked, host, ip.IP)
				}
			}
			// Dial the vetted IP itself, so the name cannot resolve differently a moment later.
			return d.DialContext(ctx, network, net.JoinHostPort(ips[0].IP.String(), port))
		},
	}
	return &http.Client{Timeout: timeout, Transport: tr}
}
