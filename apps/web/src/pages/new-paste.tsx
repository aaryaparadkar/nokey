import {
  type ExpiresIn,
  encryptPaste,
  generateKey,
  LANGUAGES,
  MAX_PASTE_BYTES,
  type PasteResponse,
  type Visibility,
} from "@nokey/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/sodium/ui/button";
import { Checkbox } from "@/components/sodium/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Label,
} from "@/components/sodium/ui/field";
import { Frame, FrameBody, FrameFooter, FrameMeta } from "@/components/sodium/ui/frame";
import { Input } from "@/components/sodium/ui/input";
import { Kbd } from "@/components/sodium/ui/kbd";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/sodium/ui/select";
import { Textarea } from "@/components/sodium/ui/textarea";
import { toast } from "@/components/sodium/ui/toast";
import { useSession } from "@/hooks/use-session";
import { type ApiError, api } from "@/lib/api";
import { queryKeys } from "@/lib/query";

const EXPIRY_LABELS: Record<ExpiresIn, string> = {
  "10m": "10 minutes",
  "1h": "1 hour",
  "1d": "1 day",
  "1w": "1 week",
  never: "Never",
};

const VISIBILITY_LABELS: Record<Visibility, string> = {
  unlisted: "Unlisted: anyone with the link",
  public: "Public",
  private: "Private: only you",
};

const encoder = new TextEncoder();

/** Simple controlled select over a label map. */
function PickOne<T extends string>({
  label,
  value,
  onChange,
  items,
  disabled = [],
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  items: Record<T, string>;
  disabled?: T[];
}) {
  const list = (Object.entries(items) as [T, string][]).map(([v, l]) => ({
    value: v,
    label: l,
    disabled: disabled.includes(v),
  }));
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select items={list} value={value} onValueChange={(v) => v && onChange(v as T)}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {list.map((i) => (
            <SelectItem key={i.value} value={i.value} disabled={i.disabled}>
              {i.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

export function NewPastePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useSession();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [language, setLanguage] = useState<keyof typeof LANGUAGES>("plaintext");
  const [visibility, setVisibility] = useState<Visibility>("unlisted");
  const [expiresIn, setExpiresIn] = useState<ExpiresIn>("1w");
  const [burnAfterRead, setBurnAfterRead] = useState(false);
  const [encrypt, setEncrypt] = useState(false);

  const bytes = encoder.encode(content).byteLength;
  const tooBig = bytes > MAX_PASTE_BYTES;
  const effectiveVisibility = !user && visibility === "private" ? "unlisted" : visibility;

  const create = useMutation<{ paste: PasteResponse; key?: string }, ApiError>({
    mutationFn: async () => {
      const common = { visibility: effectiveVisibility, expiresIn, burnAfterRead };
      if (!encrypt) {
        const paste = await api.createPaste({
          ...common,
          title: title.trim() || undefined,
          content,
          language,
        });
        return { paste };
      }
      // The key never leaves this tab except in the link's #fragment.
      const key = generateKey();
      const sealed = await encryptPaste(
        { title: title.trim() || undefined, content, language },
        key,
      );
      const paste = await api.createPaste({ ...common, content: sealed, encrypted: true });
      return { paste, key };
    },
    onSuccess: ({ paste, key }) => {
      qc.invalidateQueries({ queryKey: queryKeys.myPastes });
      // Seed the view so a burn paste isn't fetched (and the creator sees it once).
      qc.setQueryData(queryKeys.paste(paste.id), paste);
      toast.success("Paste created");
      navigate(`/p/${paste.id}${key ? `#${key}` : ""}`, { state: { created: true } });
    },
  });

  const canSubmit = content.length > 0 && !tooBig && !create.isPending;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (canSubmit) create.mutate();
  };

  return (
    <form className="space-y-4" onSubmit={submit}>
      <h1 className="type-title">New paste</h1>
      <Frame aria-label="New paste">
        <FrameBody className="space-y-4">
          <Field>
            <FieldLabel optional>Title</FieldLabel>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </Field>
          <Field invalid={tooBig || !!create.error}>
            <FieldLabel>Content</FieldLabel>
            <Textarea
              resizable
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
              }}
              rows={16}
              spellCheck={false}
              autoFocus
              aria-invalid={tooBig}
            />
            {tooBig ? (
              <FieldError>Paste is larger than {MAX_PASTE_BYTES / 1024} KB</FieldError>
            ) : create.error ? (
              <FieldError>{create.error.message}</FieldError>
            ) : (
              <FieldDescription>
                {(bytes / 1024).toFixed(1)} of {MAX_PASTE_BYTES / 1024} KB
              </FieldDescription>
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <PickOne label="Language" value={language} onChange={setLanguage} items={LANGUAGES} />
            <PickOne
              label="Visibility"
              value={effectiveVisibility}
              onChange={setVisibility}
              items={VISIBILITY_LABELS}
              disabled={user ? [] : ["private"]}
            />
            <PickOne
              label="Expires"
              value={expiresIn}
              onChange={setExpiresIn}
              items={EXPIRY_LABELS}
            />
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <Label className="flex items-center gap-2">
              <Checkbox checked={burnAfterRead} onCheckedChange={setBurnAfterRead} />
              <span className="type-body-sm text-text-1">Burn after reading</span>
            </Label>
            <Label className="flex items-center gap-2">
              <Checkbox checked={encrypt} onCheckedChange={setEncrypt} />
              <span className="type-body-sm text-text-1">End-to-end encrypt</span>
            </Label>
          </div>
          {encrypt && (
            <p className="type-caption text-text-2">
              Your browser encrypts the title, content and language before upload. The key is only
              in the link after the #, which browsers never send to a server, so nokey can't read
              it. Lose the link and the paste can't be recovered.
            </p>
          )}
          {!user && (
            <p className="type-caption text-text-2">
              Signed out pastes can't be deleted later. Sign in to keep track of them.
            </p>
          )}
        </FrameBody>
        <FrameFooter>
          <FrameMeta className="max-sm:hidden">
            <Kbd keys="mod+enter" /> to create
          </FrameMeta>
          <Button
            type="submit"
            className="ml-auto"
            disabled={!canSubmit}
            pending={create.isPending}
          >
            Create paste
          </Button>
        </FrameFooter>
      </Frame>
    </form>
  );
}
