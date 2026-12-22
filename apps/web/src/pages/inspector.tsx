import { useEffect, useState } from "react";
import { Link } from "react-router";
import { CodeView } from "@/components/code-view";
import { Alert, AlertDescription, AlertTitle } from "@/components/sodium/ui/alert";
import { Button, buttonVariants } from "@/components/sodium/ui/button";
import { CopyButton } from "@/components/sodium/ui/copy-button";
import {
  DataList,
  DataListItem,
  DataListLabel,
  DataListValue,
} from "@/components/sodium/ui/data-list";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/sodium/ui/empty-state";
import {
  Frame,
  FrameActions,
  FrameBody,
  FrameDescription,
  FrameHeader,
  FrameTitle,
} from "@/components/sodium/ui/frame";
import { SegmentedControl, SegmentedControlItem } from "@/components/sodium/ui/segmented-control";
import { Status } from "@/components/sodium/ui/status";
import { type Ceremony, clearCeremonies, useCeremonies } from "@/lib/ceremony-log";
import {
  type AuthenticatorData,
  algName,
  type Check,
  type ClientData,
  clientChecks,
  decodeClientData,
  FLAG_BITS,
  fromB64url,
  parseAttestationObject,
  parseAuthenticatorData,
  toHex,
} from "@/lib/webauthn/decode";

const timeFmt = new Intl.DateTimeFormat(undefined, { timeStyle: "medium" });

export function InspectorPage() {
  const ceremonies = useCeremonies();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = ceremonies.find((c) => c.id === selectedId) ?? ceremonies[0];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="type-title">Ceremony inspector</h1>
        {ceremonies.length > 0 && (
          <Button variant="ghost" size="sm" onClick={clearCeremonies}>
            Clear history
          </Button>
        )}
      </div>
      <p className="type-body-sm max-w-160 text-text-2">
        Every passkey ceremony in this tab, decoded: what the server asked for, what your browser
        and authenticator answered, and the checks that make it phishing-proof. Kept in this tab's
        memory only, and gone when you close it.
      </p>

      {!selected ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No ceremonies yet</EmptyTitle>
            <EmptyDescription>
              Sign in, create an account or add a passkey in this tab, then come back here.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Link to="/login" className={buttonVariants({ variant: "secondary" })}>
              Go to sign in
            </Link>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          {ceremonies.length > 1 && (
            <SegmentedControl
              size="sm"
              aria-label="Ceremony"
              value={String(selected.id)}
              onValueChange={(v) => setSelectedId(Number(v))}
            >
              {ceremonies.map((c) => (
                <SegmentedControlItem key={c.id} value={String(c.id)}>
                  {c.label} {timeFmt.format(c.startedAt)}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          )}
          <CeremonyView key={selected.id} ceremony={selected} />
        </>
      )}
    </div>
  );
}

type Decoded = {
  clientData: ClientData;
  authData: AuthenticatorData;
  fmt?: string;
  attStmtKeys?: string[];
  signature?: Uint8Array;
  userHandle?: string;
  checks: Check[];
};

async function decode(c: Ceremony): Promise<Decoded | null> {
  const res = c.response?.response as Record<string, string> | undefined;
  const challenge = c.options?.challenge as string | undefined;
  const rpId =
    (c.kind === "registration"
      ? (c.options?.rp as { id?: string } | undefined)?.id
      : (c.options?.rpId as string | undefined)) ?? location.hostname;
  if (!res?.clientDataJSON || !challenge) return null;
  const clientData = decodeClientData(res.clientDataJSON);
  let authData: AuthenticatorData;
  let extra: Partial<Decoded> = {};
  if (c.kind === "registration") {
    const att = parseAttestationObject(res.attestationObject ?? "");
    authData = att.authData;
    extra = { fmt: att.fmt, attStmtKeys: att.attStmtKeys };
  } else {
    authData = parseAuthenticatorData(fromB64url(res.authenticatorData ?? ""));
    extra = { signature: fromB64url(res.signature ?? ""), userHandle: res.userHandle };
  }
  const checks = await clientChecks(c.kind, {
    clientData,
    authData,
    challenge,
    rpId,
    origin: location.origin,
  });
  return { clientData, authData, checks, ...extra };
}

function CeremonyView({ ceremony: c }: { ceremony: Ceremony }) {
  const [decoded, setDecoded] = useState<Decoded | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    decode(c)
      .then((d) => live && setDecoded(d))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [c]);

  return (
    <div className="space-y-4">
      <Outcome ceremony={c} />
      {error && (
        <Alert status="fail">
          <AlertTitle>Could not decode this response</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {c.options && <OptionsFrame ceremony={c} />}
      {decoded && (
        <>
          <ChecksFrame checks={decoded.checks} />
          <ClientDataFrame clientData={decoded.clientData} />
          <AuthDataFrame authData={decoded.authData} kind={c.kind} />
          {c.kind === "registration" ? (
            <CredentialFrame decoded={decoded} />
          ) : (
            <SignatureFrame decoded={decoded} />
          )}
        </>
      )}
      <RawFrame ceremony={c} />
    </div>
  );
}

function Outcome({ ceremony: c }: { ceremony: Ceremony }) {
  const stages = ["options", "browser", "server"] as const;
  const names = { options: "Server options", browser: "Authenticator", server: "Server verify" };
  const reached = c.outcome?.ok
    ? 3
    : c.outcome
      ? stages.indexOf(c.outcome.stage)
      : c.response
        ? 2
        : c.options
          ? 1
          : 0;
  return (
    <Frame aria-label="Outcome">
      <FrameHeader>
        <FrameTitle>
          {c.label}, {c.kind}
        </FrameTitle>
        <FrameActions>
          {c.durationMs !== null && (
            <span className="type-code-sm text-text-2">{(c.durationMs / 1000).toFixed(1)} s</span>
          )}
        </FrameActions>
      </FrameHeader>
      <FrameBody>
        <ol className="flex flex-wrap gap-x-6 gap-y-2">
          {stages.map((s, i) => (
            <li key={s}>
              <Status
                status={
                  i < reached
                    ? "ok"
                    : i === reached && c.outcome && !c.outcome.ok
                      ? "fail"
                      : c.outcome
                        ? "idle"
                        : "running"
                }
              >
                {names[s]}
              </Status>
            </li>
          ))}
        </ol>
        {c.outcome && !c.outcome.ok && (
          <p className="type-body-sm text-fail-text">{c.outcome.message}</p>
        )}
      </FrameBody>
    </Frame>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Frame aria-label={title}>
      <FrameHeader>
        <FrameTitle>{title}</FrameTitle>
      </FrameHeader>
      <FrameBody>
        <FrameDescription>{description}</FrameDescription>
        {children}
      </FrameBody>
    </Frame>
  );
}

const short = (s: string, n = 24) => (s.length > n ? `${s.slice(0, n)}…` : s);

function OptionsFrame({ ceremony: c }: { ceremony: Ceremony }) {
  const o = c.options ?? {};
  const sel = o.authenticatorSelection as Record<string, string> | undefined;
  const list = (o.excludeCredentials ?? o.allowCredentials) as { id: string }[] | undefined;
  const user = o.user as { id: string; name: string } | undefined;
  return (
    <Section
      title="1. Server options"
      description={
        c.kind === "registration"
          ? "The server asks the browser to create a key pair bound to this site, for this user."
          : "The server asks for a signature over a fresh challenge. allowCredentials is empty: any of your passkeys for this site may answer (usernameless)."
      }
    >
      <DataList>
        <Pair
          label="Challenge"
          value={`${short(String(o.challenge))} (${fromB64url(String(o.challenge)).length} random bytes, single use)`}
        />
        <Pair
          label="RP ID"
          value={String((o.rp as { id?: string })?.id ?? o.rpId ?? location.hostname)}
        />
        {user && <Pair label="User handle" value={`${user.id} (random, not your name)`} />}
        {user && <Pair label="User name" value={user.name} />}
        {sel && (
          <Pair
            label="Resident key"
            value={`${sel.residentKey}: the passkey stores the user handle, so sign-in needs no username`}
          />
        )}
        <Pair
          label="User verification"
          value={String(sel?.userVerification ?? o.userVerification ?? "preferred")}
        />
        {o.attestation !== undefined && <Pair label="Attestation" value={String(o.attestation)} />}
        <Pair
          label={c.kind === "registration" ? "Exclude" : "Allow"}
          value={
            list?.length
              ? `${list.length} credential(s): ${list.map((x) => short(x.id, 10)).join(", ")}`
              : "None"
          }
        />
        {Array.isArray(o.pubKeyCredParams) && (
          <Pair
            label="Algorithms"
            value={(o.pubKeyCredParams as { alg: number }[])
              .map((p) => `${p.alg} ${algName(p.alg)}`)
              .join(", ")}
          />
        )}
        <Pair
          label="Timeout"
          value={o.timeout ? `${Number(o.timeout) / 1000} s` : "Browser default"}
        />
      </DataList>
    </Section>
  );
}

function ChecksFrame({ checks }: { checks: Check[] }) {
  return (
    <Section
      title="2. Checks"
      description="The server makes these checks before it trusts anything. Here they're redone in your browser, so you can see each one."
    >
      <ul className="space-y-2">
        {checks.map((c) => (
          <li key={c.label} className="flex flex-wrap items-baseline gap-x-3">
            <Status status={c.ok ? "ok" : "fail"}>{c.label}</Status>
            <span className="type-body-sm text-text-2">{c.detail}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ClientDataFrame({ clientData }: { clientData: ClientData }) {
  return (
    <Section
      title="3. Client data"
      description="Written by the browser, not the page. It stamps the real origin, which is why a lookalike site can't reuse your passkey. Its SHA-256 is part of what gets signed."
    >
      <CodeView code={JSON.stringify(clientData, null, 2)} language="json" />
    </Section>
  );
}

function AuthDataFrame({
  authData: a,
  kind,
}: {
  authData: AuthenticatorData;
  kind: Ceremony["kind"];
}) {
  return (
    <Section
      title="4. Authenticator data"
      description={`${a.length} bytes from the authenticator: a hash of the site it thinks it's talking to, flags and a counter.`}
    >
      <DataList>
        <Pair label="RP ID hash" value={a.rpIdHash} />
        <Pair
          label="Flags"
          value={`0x${a.flagsByte.toString(16).padStart(2, "0")} (${a.flagsByte.toString(2).padStart(8, "0")})`}
        />
        <Pair
          label="Sign count"
          value={
            a.signCount === 0
              ? "0: synced passkeys don't count, so clone detection is off for them"
              : `${a.signCount}: must go up every time, or the key may be cloned`
          }
        />
      </DataList>
      <ul className="grid gap-2 sm:grid-cols-2">
        {FLAG_BITS.map((f) => (
          <li key={f.key} className="flex items-baseline gap-3">
            <Status status={a.flags[f.key] ? "ok" : "idle"} className="w-10 shrink-0">
              {f.key}
            </Status>
            <span className="type-body-sm">
              <span className="text-text-1">{f.name}.</span>{" "}
              <span className="text-text-2">
                {f.about}
                {f.key === "AT" && kind === "authentication" && " Not set: sign-in sends no key."}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function CredentialFrame({ decoded }: { decoded: Decoded }) {
  const att = decoded.authData.attested;
  return (
    <Section
      title="5. New credential"
      description="The public half of the new key pair. The server stores it; the private half never leaves the authenticator."
    >
      <DataList>
        <Pair
          label="Attestation"
          value={`${decoded.fmt}${decoded.fmt === "none" ? ": nokey doesn't ask the authenticator to prove its make, so this works with any passkey provider" : ""}`}
        />
        {att && (
          <>
            <Pair label="Credential ID" value={att.credentialId} />
            <Pair
              label="AAGUID"
              value={`${att.aaguid}${att.provider ? ` (${att.provider})` : ""}`}
            />
            <Pair label="Key type" value={att.publicKey.kty} />
            <Pair label="Algorithm" value={att.publicKey.alg ?? "Not given"} />
            {att.publicKey.crv && <Pair label="Curve" value={att.publicKey.crv} />}
          </>
        )}
      </DataList>
      {att && (
        <details>
          <summary className="type-label-sm cursor-pointer text-text-2">COSE key fields</summary>
          <DataList className="mt-2">
            {att.publicKey.fields.map((f) => (
              <Pair key={f.label} label={String(f.label)} value={f.value} />
            ))}
          </DataList>
        </details>
      )}
    </Section>
  );
}

function SignatureFrame({ decoded }: { decoded: Decoded }) {
  return (
    <Section
      title="5. Signature"
      description="The authenticator signed authenticatorData followed by SHA-256(clientDataJSON) with the private key. The server verifies it with the public key it stored at registration."
    >
      <DataList>
        <Pair
          label="Signature"
          value={`${decoded.signature?.length ?? 0} bytes: ${toHex(decoded.signature ?? new Uint8Array()).slice(0, 48)}…`}
        />
        <Pair
          label="Signed bytes"
          value={`authenticatorData (${decoded.authData.length}) + SHA-256(clientDataJSON) (32)`}
        />
        <Pair
          label="User handle"
          value={
            decoded.userHandle
              ? `${decoded.userHandle}: tells the server which account, with no username typed`
              : "Not returned"
          }
        />
      </DataList>
    </Section>
  );
}

function RawFrame({ ceremony: c }: { ceremony: Ceremony }) {
  const [which, setWhich] = useState<"options" | "response">("options");
  const raw = JSON.stringify(which === "options" ? c.options : c.response, null, 2) ?? "null";
  return (
    <Frame aria-label="Raw JSON">
      <FrameHeader>
        <FrameTitle>Raw JSON</FrameTitle>
        <FrameActions>
          <SegmentedControl
            size="sm"
            aria-label="Which message"
            value={which}
            onValueChange={(v) => setWhich(v as "options" | "response")}
          >
            <SegmentedControlItem value="options">Options</SegmentedControlItem>
            <SegmentedControlItem value="response" disabled={!c.response}>
              Response
            </SegmentedControlItem>
          </SegmentedControl>
          <CopyButton value={raw} label={`raw ${which} JSON`} />
        </FrameActions>
      </FrameHeader>
      <FrameBody padding="none">
        <CodeView code={raw} language="json" />
      </FrameBody>
    </Frame>
  );
}

function Pair({ label, value }: { label: string; value: string }) {
  return (
    <DataListItem>
      <DataListLabel>{label}</DataListLabel>
      <DataListValue className="break-all">{value}</DataListValue>
    </DataListItem>
  );
}
