TSC:= ./node_modules/.bin/tsc
SETMEUP:= ./node_modules/.bin/setmeup

# Clean compiled resources and dependencies
clean:
	rm -rf ./.nuxt
	rm -rf ./.output
	rm -rf ./node_modules
	rm -f package-lock.json

# Compile and build resources
build:
	npm run build

# Update dependencies and set new version
update:
	-rm -rf ./node_modules/strautomator-core
	-ncu -u -x nuxt
	npm version $(shell date '+%g %V %u %H %M' | awk '{print $$1"."($$2+0)$$3"."($$4*100+$$5)}') --force --allow-same-version --no-git-tag-version
	npm install
	-npm audit fix

# Run the app locally (dev server with hot reload)
dev:
	-cp -r ../core/settings*.json ./node_modules/strautomator-core/
	-cp -r ../core/lib/. ./node_modules/strautomator-core/lib/
	npm run dev

# Encrypt settings
encrypt:
	$(SETMEUP) encrypt ./settings.secret.json

# Decrypt settings
decrypt:
	$(SETMEUP) decrypt ./settings.secret.json

.PHONY: build encrypt decrypt
