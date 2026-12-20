package mail

import (
	"encoding/base64"
	"io"
	"mime"
	netmail "net/mail"
	"strings"
	"testing"
	"time"
)

func TestComposeKeepsVietnameseAndBlocksHeaderInjection(t *testing.T) {
	from, _ := netmail.ParseAddress("Lạc <no-reply@lac.vn>")
	to, _ := netmail.ParseAddress("an@congty.vn")
	body := strings.Repeat("Mở liên kết này để đặt mật khẩu mới. ", 10)
	raw := compose(from, to, Message{Subject: "Đặt lại\r\nBcc: evil@x.vn", Body: body}, time.Now())

	m, err := netmail.ReadMessage(strings.NewReader(string(raw)))
	if err != nil {
		t.Fatal(err)
	}
	if m.Header.Get("Bcc") != "" {
		t.Fatal("subject added a Bcc header")
	}
	if s, _ := new(mime.WordDecoder).DecodeHeader(m.Header.Get("Subject")); s != "Đặt lại Bcc: evil@x.vn" {
		t.Fatalf("subject = %q", s)
	}
	enc, _ := io.ReadAll(m.Body)
	got, err := base64.StdEncoding.DecodeString(strings.ReplaceAll(string(enc), "\r\n", ""))
	if err != nil || string(got) != body {
		t.Fatalf("body = %q, %v", got, err)
	}
}
