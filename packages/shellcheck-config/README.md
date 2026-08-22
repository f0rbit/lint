# @f0rbit/shellcheck-config

The single ecosystem-wide shellcheck choice: follow sourced scripts, keep style-level findings on. Recorded once, here.

## Usage

Consumers don't install this directly — install `@f0rbit/lint` and run `bunx f0rbit-lint init`, which detects shell scripts (any tracked `*.sh` file, or `--lang shell` forced) and **byte-copies** the canonical `shellcheckrc` into the consumer repo as `.shellcheckrc`. shellcheck has no `extends`/`source` mechanism for its rc file, so copy + drift-check is the sharing mechanism: `f0rbit-lint check` compares the consumer copy byte-wise against this package's canonical file.

shellcheck itself is not an npm package — `f0rbit-lint check` only verifies it is present on `PATH` and prints an install hint (`brew install shellcheck`) when it isn't. Version pinning of the binary is out of scope; presence + a reported version is all that's checked.
