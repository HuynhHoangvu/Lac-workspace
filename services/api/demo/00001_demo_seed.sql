-- +goose Up
-- Demo-only accounts (password123). Applied only when DEMO_SEED=true; never in production.
INSERT INTO tenants (id, name, slug) VALUES ('demo-lac', 'LẠC Demo', 'lac-demo') ON CONFLICT DO NOTHING;
INSERT INTO users (id, email, display_name, password_hash, status, email_verified_at) VALUES
 ('demo-owner', 'owner@lac-demo.vn', 'Chủ sở hữu Demo', '$argon2id$v=19$m=65536,t=2,p=4$jRyxMPokIR7Ng6Szjueyug$VsHiZOz9RXhBwoiaqQFe3colWmhx1nzJKILRAQMBfM8', 'active', NOW()),
 ('demo-member', 'member@lac-demo.vn', 'Nhân viên Demo', '$argon2id$v=19$m=65536,t=2,p=4$jRyxMPokIR7Ng6Szjueyug$VsHiZOz9RXhBwoiaqQFe3colWmhx1nzJKILRAQMBfM8', 'active', NOW())
 ON CONFLICT (id) DO NOTHING;
INSERT INTO memberships (id, tenant_id, user_id, role, status, joined_at) VALUES
 ('demo-m1', 'demo-lac', 'demo-owner', 'OWNER', 'active', NOW()),
 ('demo-m2', 'demo-lac', 'demo-member', 'MEMBER', 'active', NOW())
 ON CONFLICT DO NOTHING;

-- +goose Down
DELETE FROM tenants WHERE id = 'demo-lac';
