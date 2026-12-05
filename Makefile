.DEFAULT_GOAL := dev

# ── Local development ──────────────────────────────────────────────────────────

.PHONY: dev build install setup clean assets models test test-browser test-browser-ui screenshot

test:
	npm test

# Run browser automation tests in Chrome with visible window.
# Servers start automatically. Screenshots saved to tests/results/.
# After tests finish: open tests/results/ to review and approve/deny.
test-browser: install
	@mkdir -p tests/results
	npx playwright test --config playwright.config.ts
	@echo ""
	@echo "Screenshots saved to tests/results/"
	@echo "Run: open tests/results/  to review"

# Interactive Playwright UI — step through tests visually, see each action.
test-browser-ui: install
	@mkdir -p tests/results
	npx playwright test --config playwright.config.ts --ui

# The in-game screenshot the danceparty.games lobby shows, served at /dpg/screenshot-{1280,640}.{webp,jpg}.
# Joins a Team Deathmatch in headless Chromium and writes client/public/dpg/. Commit the four files.
screenshot: install
	node scripts/screenshot.mjs

dev: install
	@open http://localhost:3000 &
	npm run dev

build: install
	npm run build

install:
	npm install

# Download free CC0 game assets (character + weapon GLB models).
# Run once after cloning, or after adding new weapons to the registry.
assets:
	@chmod +x scripts/download-assets.sh
	@bash scripts/download-assets.sh

# Copy the models listed in client/modelhub.txt from the shared modelhub repo
# into client/public/assets/modelhub/. Uses ../modelhub or $$MODELHUB_DIR if
# present, otherwise clones it, then builds the distance LODs of the heavy
# models into client/public/assets/lod/ (scripts/lod/build-lods.mjs). Commit the result.
models:
	@bash scripts/sync-models.sh

# First-time setup: install deps + download assets
setup: install assets

clean:
	rm -rf node_modules shared/node_modules client/node_modules server/node_modules \
	       shared/dist client/dist server/build

# ── Docker ─────────────────────────────────────────────────────────────────────

.PHONY: docker-build docker-up docker-down

docker-build:
	docker compose build

docker-up: docker-build
	docker compose up -d
	@echo "Game running at http://localhost"

docker-down:
	docker compose down

# ── Deployment to dedicated server ────────────────────────────────────────────
# Set DEPLOY_HOST, DEPLOY_USER, DEPLOY_PATH in your environment or override here.
# Example: make deploy DEPLOY_HOST=123.45.67.89 DEPLOY_USER=ubuntu

DEPLOY_HOST ?= your-server-ip
DEPLOY_USER ?= ubuntu
DEPLOY_PATH ?= /opt/goon
DEPLOY_SSH   = $(DEPLOY_USER)@$(DEPLOY_HOST)

.PHONY: deploy deploy-setup

deploy: build
	@echo "→ Syncing files to $(DEPLOY_SSH):$(DEPLOY_PATH)"
	rsync -avz --delete \
	  --exclude='node_modules' \
	  --exclude='.git' \
	  --exclude='client/src' \
	  --exclude='server/src' \
	  --exclude='shared/src' \
	  --include='client/dist/***' \
	  --include='server/build/***' \
	  --include='deploy/***' \
	  --include='docker-compose.yml' \
	  --include='Dockerfile' \
	  --include='package*.json' \
	  --include='*/package.json' \
	  --filter=':- .gitignore' \
	  . $(DEPLOY_SSH):$(DEPLOY_PATH)
	@echo "→ Restarting containers"
	ssh $(DEPLOY_SSH) "cd $(DEPLOY_PATH) && docker compose pull nginx && docker compose up -d --build"
	@echo "✓ Deployed to http://$(DEPLOY_HOST)"

deploy-setup:
	@echo "→ Installing Docker on $(DEPLOY_SSH)"
	ssh $(DEPLOY_SSH) "\
	  sudo apt-get update -q && \
	  sudo apt-get install -y docker.io docker-compose-plugin && \
	  sudo systemctl enable --now docker && \
	  sudo usermod -aG docker \$$USER && \
	  mkdir -p $(DEPLOY_PATH)/deploy/certs \
	"
	@echo "✓ Server ready. Now run: make deploy"
