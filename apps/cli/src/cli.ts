import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, join } from "node:path";
import { parseArgs } from "node:util";
import {
  decryptPaste,
  E2EError,
  ExpiresIn,
  encryptPaste,
  generateKey,
  LANGUAGES,
  MAX_PASTE_BYTES,
  type MeResponse,
  type MyPastesResponse,
  type PasteResponse,
  type Visibility,
} from "@nokey/shared";

export interface Io {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  env: Record<string, string | undefined>;
  /** Piped stdin as text, or null when stdin is a terminal. */
  stdin: () => Promise<string> | null;
  out: (s: string) => void;
  err: (s: string) => void;
}

interface Config {
  url: string;
  token?: string;
}

const DEFAULT_URL = "http://localhost:3000";

const HELP = `nokey: passkey-only pastebin, from the terminal

Usage
  nokey [file]                  Paste a file, or stdin, and print the link
  nokey new [file] [options]    Same, with options
  nokey get <link|id>           Print a paste (decrypts when the link has a #key)
  nokey ls                      List your pastes
  nokey rm <id>                 Delete one of your pastes
  nokey login [--url URL] <token>
                                Save an API token (make one on the Account page)
  nokey logout                  Forget the saved token
  nokey whoami                  Show who the token belongs to

Options for new
  -t, --title <text>            Title
  -l, --lang <id>               Language (default: guessed from the file name)
  -v, --visibility <v>          unlisted (default), public or private
  -x, --expires <t>             10m, 1h, 1d, 1w (default) or never
  -b, --burn                    Burn after reading
  -e, --encrypt                 End-to-end encrypt; the key is only in the printed link

Options for get
  --open                        Open a burn-after-reading paste (this destroys it)

Environment
  NOKEY_URL, NOKEY_TOKEN        Override the saved server and token
  NOKEY_CONFIG                  Config file (default ~/.config/nokey/config.json)
`;

class CliError extends Error {}

const EXT_LANG: Record<string, string> = {
  ".sh": "bash",
  ".bash": "bash",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".hpp": "cpp",
  ".cs": "csharp",
  ".css": "css",
  ".diff": "diff",
  ".patch": "diff",
  ".go": "go",
  ".html": "html",
  ".java": "java",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".json": "json",
  ".jsx": "jsx",
  ".kt": "kotlin",
  ".lua": "lua",
  ".md": "markdown",
  ".php": "php",
  ".py": "python",
  ".rb": "ruby",
  ".rs": "rust",
  ".sql": "sql",
  ".swift": "swift",
  ".toml": "toml",
  ".tsx": "tsx",
  ".ts": "typescript",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".zig": "zig",
};

export function guessLanguage(file?: string) {
  if (!file) return "plaintext";
  if (/(^|\/)Dockerfile$/.test(file)) return "dockerfile";
  return EXT_LANG[extname(file).toLowerCase()] ?? "plaintext";
}

const configPath = (env: Io["env"]) =>
  env.NOKEY_CONFIG ??
  join(env.XDG_CONFIG_HOME ?? join(env.HOME ?? homedir(), ".config"), "nokey", "config.json");

async function loadConfig(env: Io["env"]): Promise<Config> {
  let saved: Partial<Config> = {};
  try {
    saved = JSON.parse(await readFile(configPath(env), "utf8"));
  } catch {}
  return {
    url: (env.NOKEY_URL ?? saved.url ?? DEFAULT_URL).replace(/\/+$/, ""),
    token: env.NOKEY_TOKEN ?? saved.token,
  };
}

async function saveConfig(env: Io["env"], config: Config) {
  const path = configPath(env);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  await chmod(path, 0o600);
  return path;
}

function client(io: Io, config: Config) {
  return async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    let res: Response;
    try {
      res = await io.fetch(config.url + path, {
        method,
        headers: {
          ...(config.token && { Authorization: `Bearer ${config.token}` }),
          ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new CliError(`Could not reach ${config.url}`);
    }
    const data = (await res.json().catch(() => undefined)) as
      | { error?: { message?: string } }
      | undefined;
    if (!res.ok) {
      throw new CliError(data?.error?.message ?? `Request failed (${res.status})`);
    }
    return data as T;
  };
}

/** Accepts a full link (keeping its #key) or a bare id. */
export function parseTarget(target: string) {
  const m = target.match(/(?:\/p\/)?([A-Za-z0-9_-]{10})(?:#(.+))?$/);
  if (!m?.[1]) throw new CliError(`Not a paste link or id: ${target}`);
  return { id: m[1], key: m[2] };
}

export async function run(argv: string[], io: Io): Promise<number> {
  try {
    await dispatch(argv, io);
    return 0;
  } catch (e) {
    if (e instanceof CliError || e instanceof E2EError) {
      io.err(`nokey: ${e.message}\n`);
      return 1;
    }
    if (e instanceof TypeError && "code" in e && String(e.code).startsWith("ERR_PARSE_ARGS")) {
      io.err(`nokey: ${e.message}\nRun nokey --help for usage.\n`);
      return 2;
    }
    throw e;
  }
}

async function dispatch(argv: string[], io: Io) {
  const commands = ["new", "get", "ls", "rm", "login", "logout", "whoami", "help"];
  const first = argv[0];
  const cmd = first && commands.includes(first) ? first : "new";
  const rest = cmd === first ? argv.slice(1) : argv;
  if (cmd === "help" || rest.includes("--help") || rest.includes("-h")) return io.out(HELP);

  const config = await loadConfig(io.env);
  const api = client(io, config);

  switch (cmd) {
    case "new":
      return newPaste(rest, io, config, api);
    case "get": {
      const { values, positionals } = parseArgs({
        args: rest,
        options: { open: { type: "boolean" } },
        allowPositionals: true,
      });
      if (positionals.length !== 1) throw new CliError("Usage: nokey get <link|id>");
      const { id, key } = parseTarget(positionals[0] as string);
      let paste = await api<PasteResponse>("GET", `/api/pastes/${id}`);
      if (paste.content === null) {
        if (!values.open) {
          throw new CliError(
            "This paste burns after reading. Run again with --open to read it; that destroys it.",
          );
        }
        paste = await api<PasteResponse>("POST", `/api/pastes/${id}/open`);
      }
      let content = paste.content ?? "";
      if (paste.encrypted) {
        if (!key) throw new CliError("This paste is encrypted; pass the full link with its #key");
        content = (await decryptPaste(content, key)).content;
      }
      return io.out(content.endsWith("\n") ? content : `${content}\n`);
    }
    case "ls": {
      need(config);
      const { pastes } = await api<MyPastesResponse>("GET", "/api/me/pastes");
      if (!pastes.length) return io.out("No pastes yet.\n");
      for (const p of pastes) {
        const name = p.encrypted ? "(encrypted)" : p.title || "(untitled)";
        const flags = [p.visibility, p.burnAfterRead && "burn", p.encrypted && "e2e"]
          .filter(Boolean)
          .join(",");
        io.out(`${p.id}  ${p.createdAt.slice(0, 10)}  ${flags.padEnd(18)} ${name}\n`);
      }
      return;
    }
    case "rm": {
      need(config);
      if (rest.length !== 1) throw new CliError("Usage: nokey rm <id>");
      const { id } = parseTarget(rest[0] as string);
      await api("DELETE", `/api/pastes/${id}`);
      return io.out(`Deleted ${id}\n`);
    }
    case "login": {
      const { values, positionals } = parseArgs({
        args: rest,
        options: { url: { type: "string" } },
        allowPositionals: true,
      });
      const token = positionals[0] ?? (await io.stdin())?.trim();
      if (!token) throw new CliError("Usage: nokey login [--url URL] <token>");
      const next = { url: (values.url ?? config.url).replace(/\/+$/, ""), token };
      const { user } = await client(io, next)<MeResponse>("GET", "/api/me");
      const path = await saveConfig(io.env, next);
      return io.out(`Signed in to ${next.url} as ${user.handle ?? user.id}. Saved to ${path}\n`);
    }
    case "logout": {
      await rm(configPath(io.env), { force: true });
      return io.out("Forgot the saved token. Revoke it on the Account page if it leaked.\n");
    }
    case "whoami": {
      need(config);
      const { user } = await api<MeResponse>("GET", "/api/me");
      return io.out(`${user.handle ?? user.id} on ${config.url}\n`);
    }
  }
}

function need(config: Config) {
  if (!config.token) {
    throw new CliError(
      "Not signed in. Make a token on the Account page, then: nokey login <token>",
    );
  }
}

async function newPaste(args: string[], io: Io, config: Config, api: ReturnType<typeof client>) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      title: { type: "string", short: "t" },
      lang: { type: "string", short: "l" },
      visibility: { type: "string", short: "v" },
      expires: { type: "string", short: "x" },
      burn: { type: "boolean", short: "b" },
      encrypt: { type: "boolean", short: "e" },
    },
    allowPositionals: true,
  });
  if (positionals.length > 1) throw new CliError("Paste one file at a time");
  const file = positionals[0];
  let content: string;
  if (file && file !== "-") {
    try {
      content = await readFile(file, "utf8");
    } catch {
      throw new CliError(`Can't read ${file}`);
    }
  } else {
    const piped = io.stdin();
    if (!piped) throw new CliError("Nothing to paste. Pipe something in, or name a file.");
    content = await piped;
  }
  if (!content) throw new CliError("Nothing to paste: the input is empty");
  if (new TextEncoder().encode(content).byteLength > MAX_PASTE_BYTES) {
    throw new CliError(`Paste is larger than ${MAX_PASTE_BYTES / 1024} KB`);
  }

  const visibility = (values.visibility ?? "unlisted") as Visibility;
  if (!["unlisted", "public", "private"].includes(visibility)) {
    throw new CliError("--visibility must be unlisted, public or private");
  }
  if (visibility === "private" && !config.token) {
    throw new CliError("Private pastes need a token: nokey login <token>");
  }
  const expires = ExpiresIn.safeParse(values.expires ?? "1w");
  if (!expires.success) throw new CliError("--expires must be 10m, 1h, 1d, 1w or never");
  const language = values.lang ?? guessLanguage(file);
  if (values.lang && !(values.lang in LANGUAGES)) {
    io.err(`nokey: unknown language "${values.lang}", it will show as plain text\n`);
  }

  const common = { visibility, expiresIn: expires.data, burnAfterRead: !!values.burn };
  let key: string | undefined;
  let body: Record<string, unknown>;
  if (values.encrypt) {
    key = generateKey();
    const sealed = await encryptPaste({ title: values.title, content, language }, key);
    body = { ...common, content: sealed, encrypted: true };
  } else {
    body = { ...common, title: values.title, content, language };
  }
  const paste = await api<PasteResponse>("POST", "/api/pastes", body);
  io.out(`${config.url}/p/${paste.id}${key ? `#${key}` : ""}\n`);
}
