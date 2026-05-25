db\:up:
	docker compose up -d mongo

db\:down:
	docker compose down

db\:nuke:
	docker compose down -v

dev:
	pnpm dev

dev\:web:
	pnpm exec turbo run dev --filter=@alertrade/web

dev\:server:
	pnpm exec turbo run dev --filter=@alertrade/server

test:
	pnpm --filter @alertrade/server test

test\:coverage:
	pnpm --filter @alertrade/server test:coverage

test\:e2e:
	pnpm exec playwright test

test\:e2e-install:
	pnpm exec playwright install chromium

test\:all:
	make test && make test:e2e

clean:
	pnpm clean

clean\:all:
	pnpm clean:all
