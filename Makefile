.DEFAULT_GOAL := help
SHELL := /bin/sh

API_DIR := services/api

.PHONY: help up down logs ps migrate migrate-create sqlc lint test test-int seed api-run web-run tools

help: ## List targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

up: ## Start the full stack
	docker compose up -d --build

down: ## Stop the stack
	docker compose down

logs: ## Tail all logs
	docker compose logs -f

ps: ## Show container status
	docker compose ps

migrate: ## Apply DB migrations
	docker compose exec api sh -c 'goose -dir /migrations postgres "$$DATABASE_URL" up'

migrate-down: ## Roll back one migration
	docker compose exec api sh -c 'goose -dir /migrations postgres "$$DATABASE_URL" down'

migrate-create: ## Create a migration: make migrate-create name=add_foo
	cd $(API_DIR) && goose -dir migrations create $(name) sql

sqlc: ## Regenerate type-safe DB code
	cd $(API_DIR) && sqlc generate

lint: ## Run linters
	cd $(API_DIR) && golangci-lint run ./...

test: ## Run unit tests
	cd $(API_DIR) && go test ./... -short

test-int: ## Run integration tests (needs Docker)
	cd $(API_DIR) && go test ./... -run Integration -count=1

seed: ## Load demo accounts and sample data (development only, password123)
	sed '/goose Down/,$$d' $(API_DIR)/demo/00001_demo_seed.sql | cat - scripts/seed/*.sql | docker compose exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

api-run: ## Run the API locally (hot infra via docker compose)
	cd $(API_DIR) && go run ./cmd/api

web-run: ## Run the web app locally
	cd apps/web && pnpm dev

tools: ## Install dev tooling
	go install github.com/pressly/goose/v3/cmd/goose@latest
	go install github.com/sqlc-dev/sqlc/cmd/sqlc@latest
	go install github.com/golangci/golangci-lint/cmd/golangci-lint@latest
