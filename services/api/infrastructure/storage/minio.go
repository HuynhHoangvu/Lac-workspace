package storage

import (
	"context"
	"fmt"
	"io"
	"net/url"
	"strings"
	"time"

	"github.com/lark-platform/api/shared/config"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

type minioStore struct {
	client *minio.Client
	bucket string
	// signer signs presigned URLs against the public endpoint (the host is part
	// of the signature, so rewriting it afterwards would break the upload). It is
	// the same as client when no separate public endpoint is configured.
	signer *minio.Client
}

// NewMinio builds a Storage backed by an S3-compatible endpoint.
func NewMinio(cfg config.StorageConfig) (Storage, error) {
	endpoint := stripScheme(cfg.Endpoint)
	client, err := minio.New(endpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.AccessKey, cfg.SecretKey, ""),
		Secure: cfg.UseSSL,
		Region: cfg.Region,
	})
	if err != nil {
		return nil, fmt.Errorf("minio client: %w", err)
	}
	signer := client
	if pub := stripScheme(cfg.PublicEndpoint); pub != "" && pub != endpoint {
		region := cfg.Region
		if region == "" {
			region = "us-east-1" // explicit, so signing never needs a network lookup
		}
		signer, err = minio.New(pub, &minio.Options{
			Creds:  credentials.NewStaticV4(cfg.AccessKey, cfg.SecretKey, ""),
			Secure: strings.HasPrefix(cfg.PublicEndpoint, "https://"),
			Region: region,
		})
		if err != nil {
			return nil, fmt.Errorf("minio signer: %w", err)
		}
	}
	return &minioStore{client: client, bucket: cfg.Bucket, signer: signer}, nil
}

func (m *minioStore) Put(ctx context.Context, key string, r io.Reader, size int64, contentType string) error {
	_, err := m.client.PutObject(ctx, m.bucket, key, r, size, minio.PutObjectOptions{ContentType: contentType})
	return err
}

func (m *minioStore) Get(ctx context.Context, key string) (io.ReadCloser, error) {
	obj, err := m.client.GetObject(ctx, m.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, err
	}
	return obj, nil
}

func (m *minioStore) SignedGetURL(ctx context.Context, key string, ttl time.Duration) (string, error) {
	u, err := m.signer.PresignedGetObject(ctx, m.bucket, key, ttl, url.Values{})
	if err != nil {
		return "", err
	}
	return u.String(), nil
}

func (m *minioStore) SignedPutURL(ctx context.Context, key string, ttl time.Duration) (string, error) {
	u, err := m.signer.PresignedPutObject(ctx, m.bucket, key, ttl)
	if err != nil {
		return "", err
	}
	return u.String(), nil
}

func (m *minioStore) Delete(ctx context.Context, key string) error {
	return m.client.RemoveObject(ctx, m.bucket, key, minio.RemoveObjectOptions{})
}

func stripScheme(s string) string {
	s = strings.TrimPrefix(s, "https://")
	s = strings.TrimPrefix(s, "http://")
	return strings.TrimSuffix(s, "/")
}

func (m *minioStore) Stat(ctx context.Context, key string) (int64, bool, error) {
	info, err := m.client.StatObject(ctx, m.bucket, key, minio.StatObjectOptions{})
	if err != nil {
		if minio.ToErrorResponse(err).Code == "NoSuchKey" {
			return 0, false, nil
		}
		return 0, false, err
	}
	return info.Size, true, nil
}
