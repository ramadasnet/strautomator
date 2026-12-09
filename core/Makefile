MOCHA:= ./node_modules/.bin/mocha
ISTANBUL:= ./node_modules/.bin/nyc
TSC:= ./node_modules/.bin/tsc
SETMEUP:= ./node_modules/.bin/setmeup

# Clean compiled resources and dependencies
clean:
	rm -rf ./lib
	rm -rf ./node_modules
	rm -f package-lock.json

# Compile TypeScript to JS
build:
	$(TSC)

# Update dependencies and set new version
update:
	-ncu -u -x chai,chalk,flatbush
	-ncu -u --target minor
	npm version $(shell date '+%g %V %u %H %M' | awk '{print $$1"."($$2+0)$$3"."($$4*100+$$5)}') --force --allow-same-version --no-git-tag-version
	npm install
	$(TSC)

# Dry run (check if startup() is completing).
dry-run:
	$(TSC)
	node dry-run.js

# Run basic tests
test:
	$(TSC)
	@NODE_ENV=test $(MOCHA) --trace-warnings --exit -u tdd -R spec

# Encrypt settings
encrypt:
	$(SETMEUP) encrypt ./settings.secret.json

# Decrypt settings
decrypt:
	$(SETMEUP) decrypt ./settings.secret.json

.PHONY: build test
