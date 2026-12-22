# The nokey CLI

## Install

```sh
bun run --filter @nokey/cli build          # → apps/cli/dist/nokey (standalone)
install -m 755 apps/cli/dist/nokey ~/.local/bin/
```

Or run it from the repo with Bun: `bun apps/cli/src/bin.ts ...`.

## Sign in

You only need this for private pastes, `ls`, `rm` and `whoami`. Unlisted and
public pastes work without signing in.

1. On the **Account** page, under **API tokens**, choose **New token**.
2. Copy the `nokey login` command it shows and run it:

```sh
nokey login --url https://your.host nk_...
```

The token is saved to `~/.config/nokey/config.json` with permissions `600`.
`nokey logout` forgets it; revoke it on the Account page if it might have
leaked.

## Commands

```
nokey [file]                  Paste a file, or stdin, and print the link
nokey new [file] [options]    Same, with options
nokey get <link|id> [--open]  Print a paste
nokey ls                      List your pastes
nokey rm <id>                 Delete one of your pastes
nokey whoami
nokey login [--url URL] <token>
nokey logout
```

Options for `new`:

| Option                 |                                                          |
| ---------------------- | -------------------------------------------------------- |
| `-t, --title <text>`   | Title                                                    |
| `-l, --lang <id>`      | Language. Default: guessed from the file extension.      |
| `-v, --visibility <v>` | `unlisted` (default), `public` or `private`              |
| `-x, --expires <t>`    | `10m`, `1h`, `1d`, `1w` (default) or `never`             |
| `-b, --burn`           | Burn after reading                                       |
| `-e, --encrypt`        | End-to-end encrypt. The key is only in the printed link. |

## Examples

```sh
nokey main.rs                                 # language: rust
git diff | nokey -l diff -t "WIP" -x 1d
nokey -e -b .env                              # encrypted, read once
nokey get "https://your.host/p/AbCdEf1234#key" > out.txt
nokey get --open https://your.host/p/AbCdEf1234   # reads and destroys a burn paste
```

Quote links that contain `#`: some shells treat it as the start of a comment.

## Environment

| Variable       |                                                  |
| -------------- | ------------------------------------------------ |
| `NOKEY_URL`    | Server URL; overrides the saved one.             |
| `NOKEY_TOKEN`  | API token; overrides the saved one. Handy in CI. |
| `NOKEY_CONFIG` | Config file path.                                |

Exit codes: `0` success, `1` error (message on stderr), `2` bad arguments.
