# Aevum Starter Kit. Run `make help` for the list.
SHELL := /bin/bash
.DEFAULT_GOAL := help

AEVUM_RPC   ?= https://rpc-test.qday.info
LOCAL_RPC   ?= http://127.0.0.1:8545
# Own port, so wallets can hold it next to an existing "Localhost 8545" / anvil network
# (MetaMask refuses two networks with the same RPC URL).
FORK_PORT   ?= 8555
FORK_RPC    ?= http://127.0.0.1:$(FORK_PORT)
TUSD8       := 0x456569838f1d43009A91ebA4263147Afd7233483
# tUSD8's master minter. Only used on a local fork, where anyone can impersonate it.
TUSD8_MM    := 0x4d4b7031D35B74215bebe33F6AF6e682Ea99d0b1
# anvil's first default account (public test account, local chains only).
ANVIL_0     := 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
AMOUNT      ?= 100
# `make fork` runs under its own chain ID so wallets and signatures never mix it up with the real testnet.
FORK_CHAIN  := 440050

.PHONY: help install build test test-quick coverage snapshot snapshot-check test-fork check anvil fork deploy-local deploy-fork deploy-aevum deploy-checkout-local cycle-a mint deal dev e2e drill

help: ## Show this list
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  \033[36mmake %-14s\033[0m %s\n", $$1, $$2}'

install: ## Fetch Solidity libs and JS packages
	git submodule update --init --recursive
	pnpm install

build: ## Compile contracts and check they are Shanghai-safe
	cd contracts && forge build
	node tools/check-shanghai.mjs contracts/out

test: ## Unit tests (local, no network)
	cd contracts && forge test --no-match-path 'test/fork/*' -vv

# Gas snapshot = deterministic unit tests only (fuzz and invariant gas varies run to run; the deploy script's
# gas depends on the length of the checkout path it reads config/cagar.json from).
SNAPSHOT_ARGS := --no-match-path 'test/{fork,cagar/fuzz,cagar/invariant}/*' --no-match-test '^(testFuzz|invariant)' \
  --no-match-contract '^DeployTest$$'

test-quick: ## Unit tests with 256 fuzz runs instead of 10,000 (fast local loop)
	cd contracts && FOUNDRY_PROFILE=quick forge test --no-match-path 'test/fork/*'

coverage: ## Coverage summary of the contracts (no fork tests)
	cd contracts && FOUNDRY_PROFILE=quick forge coverage --no-match-path 'test/fork/*' --no-match-coverage '(test|script|mocks)/' --report summary

snapshot: ## Rewrite contracts/.gas-snapshot after an intended gas change
	cd contracts && forge snapshot $(SNAPSHOT_ARGS)

snapshot-check: ## Fail if gas differs from contracts/.gas-snapshot
	cd contracts && forge snapshot --check $(SNAPSHOT_ARGS)

test-fork: ## Tests against the real tUSD8 on a local fork of Aevum (no funds needed)
	cd contracts && forge test --match-path 'test/fork/*' --fork-url $(AEVUM_RPC) -vv

check: build test test-fork ## Everything CI runs
	pnpm -r typecheck

anvil: ## Empty local chain (31337) with Aevum's EVM rules
	anvil --hardfork shanghai

fork: ## Local copy of Aevum testnet on 127.0.0.1:8555 (chain 440050)
	anvil --fork-url $(AEVUM_RPC) --hardfork shanghai --chain-id $(FORK_CHAIN) --port $(FORK_PORT)

DEPLOYMENTS ?= $(CURDIR)/state/deployments
# Encrypted deployer keystore and its password file (ADR 0002); both ignored by git.
DEPLOYER_KEYSTORE ?= $(CURDIR)/keystore/deployer
DEPLOYER_PASSWORD ?= $(CURDIR)/keystore/deployer.password

deploy-local: ## Deploy Cagar (MockUSD8 + 3 contracts + config merchants) to `make anvil`
	@mkdir -p $(DEPLOYMENTS)
	cd contracts && CAGAR_DEPLOYMENT_OUT=$(DEPLOYMENTS)/31337.json \
	  forge script script/Deploy.s.sol --rpc-url $(LOCAL_RPC) --broadcast --unlocked --sender $(ANVIL_0)

# Deploy from a random address nobody has the key for (anvil impersonates it), not from a public
# anvil account. Otherwise the fork's contract addresses could be claimed on the real testnet by
# anyone holding that public key.
deploy-fork: ## Deploy Cagar (real tUSD8) to `make fork`
	@test "$$(cast chain-id --rpc-url $(FORK_RPC))" = "$(FORK_CHAIN)" || (echo "This only works on 'make fork'." && exit 1)
	@mkdir -p $(DEPLOYMENTS)
	@DEPLOYER=$$(cast to-check-sum-address 0x$$(openssl rand -hex 20)); \
	  cast rpc anvil_setBalance $$DEPLOYER 0x8ac7230489e80000 --rpc-url $(FORK_RPC) > /dev/null && \
	  cast rpc anvil_impersonateAccount $$DEPLOYER --rpc-url $(FORK_RPC) > /dev/null && \
	  echo "Deploying from throwaway address $$DEPLOYER (no private key exists for it)" && \
	  cd contracts && CAGAR_DEPLOYMENT_OUT=$(DEPLOYMENTS)/$(FORK_CHAIN).json \
	  forge script script/Deploy.s.sol --rpc-url $(FORK_RPC) --broadcast --unlocked --sender $$DEPLOYER

deploy-aevum: ## Deploy Cagar to Aevum testnet from the deployer keystore (keystore/deployer)
	@test -f "$(DEPLOYER_KEYSTORE)" || (echo "No keystore at $(DEPLOYER_KEYSTORE) (see docs/decisions/0002)." && exit 1)
	@mkdir -p $(DEPLOYMENTS)
	cd contracts && CAGAR_DEPLOYMENT_OUT=$(DEPLOYMENTS)/44005.json \
	  forge script script/Deploy.s.sol --rpc-url $(AEVUM_RPC) --broadcast --legacy \
	  --keystore $(DEPLOYER_KEYSTORE) --password-file $(DEPLOYER_PASSWORD)

deploy-checkout-local: ## Starter-kit example: deploy MockUSD8 + Checkout to `make anvil`
	cd contracts && forge script script/DeployCheckout.s.sol --rpc-url $(LOCAL_RPC) --broadcast --unlocked --sender $(ANVIL_0)

NETWORK ?= fork
cycle-a: ## Cycle (a) on NETWORK (fork|anvil|aevum): authorize, capture twice, release
	pnpm --filter @cagar/scripts cycle-a --network $(NETWORK)

mint: ## `make anvil` only: mint AMOUNT MockUSD8 to TO. Needs CHECKOUT=<HoldVault or Checkout address>
	@test -n "$(TO)" -a -n "$(CHECKOUT)" || (echo "Usage: make mint TO=0x... CHECKOUT=0x... [AMOUNT=100]" && exit 1)
	cast send $$(cast call $(CHECKOUT) "token()(address)" --rpc-url $(LOCAL_RPC)) "mint(address,uint256)" $(TO) $$(cast parse-units $(AMOUNT) 6) \
	  --rpc-url $(LOCAL_RPC) --unlocked --from $(ANVIL_0) > /dev/null
	@echo "Minted $(AMOUNT) to $(TO)."

deal: ## `make fork` only: give TO AMOUNT tUSD8 and 10 tQDAY for gas
	@test -n "$(TO)" || (echo "Usage: make deal TO=0x... [AMOUNT=100]" && exit 1)
	@test "$$(cast chain-id --rpc-url $(FORK_RPC))" = "$(FORK_CHAIN)" || (echo "This only works on 'make fork'." && exit 1)
	@cast rpc anvil_setBalance $(TO) 0x8ac7230489e80000 --rpc-url $(FORK_RPC) > /dev/null
	@cast rpc anvil_impersonateAccount $(TUSD8_MM) --rpc-url $(FORK_RPC) > /dev/null
	@cast rpc anvil_setBalance $(TUSD8_MM) 0x56BC75E2D63100000 --rpc-url $(FORK_RPC) > /dev/null
	@cast send $(TUSD8) "configureMinter(address,uint256)" $(TUSD8_MM) 1000000000000000 --from $(TUSD8_MM) --unlocked --rpc-url $(FORK_RPC) > /dev/null
	@cast send $(TUSD8) "mint(address,uint256)" $(TO) $$(cast parse-units $(AMOUNT) 6) --from $(TUSD8_MM) --unlocked --rpc-url $(FORK_RPC) > /dev/null
	@echo "tUSD8 balance of $(TO): $$(cast call $(TUSD8) 'balanceOf(address)(uint256)' $(TO) --rpc-url $(FORK_RPC))"

DRILL_DEPLOYMENT ?= $(DEPLOYMENTS)/$(FORK_CHAIN).json
DRILL_OUT ?= $(CURDIR)/state/runs/drill-fork.json
drill: ## Injection drill with the real model on `make fork` after `make deploy-fork` (needs HACKATHON_ANTHROPIC_KEY)
	@mkdir -p $(dir $(DRILL_OUT))
	pnpm --filter @cagar/server drill --network fork --rpc $(FORK_RPC) --deployment $(DRILL_DEPLOYMENT) --out $(DRILL_OUT) \
	  --transcripts $(basename $(DRILL_OUT))-transcripts.json

e2e: ## Browser suite (Chromium 1440, WebKit iPhone 13, Chromium 320) on a throwaway chain; NETWORK=fork|anvil
	bash scripts/e2e.sh --network $(NETWORK)

dev: ## Start the web app on http://localhost:3000
	pnpm dev
