#!/usr/bin/env bash
# Runs the MSW-backed Playwright integration tests (playwright/integration) against the built platform UI.
# Usage (from the repository root): ./playwright/scripts/run-msw-tests.sh [playwright test args]
# Build the UI first if app code changed: npm run -w @ansible/platform-ui build
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# Prefer the repository's Node version (.nvmrc) when nvm is installed.
nvm_node="${NVM_DIR:-$HOME/.nvm}/versions/node"
if [[ -d "$nvm_node" ]]; then
  wanted="$(cat "$repo_root/.nvmrc")"
  match="$(ls -1 "$nvm_node" | grep -E "^v${wanted}\." | sort -V | tail -n 1 || true)"
  [[ -n "$match" ]] && export PATH="$nvm_node/$match/bin:$PATH"
fi

# Run Chromium only unless a project is chosen, e.g. --project="integration webkit".
project_args=(--project="integration chromium")
for arg in "$@"; do
  [[ "$arg" == --project* ]] && project_args=()
done

cd "$repo_root/playwright"
exec node ../node_modules/@playwright/test/cli.js test -c playwright.integration.config.ts ${project_args[@]+"${project_args[@]}"} "$@"
