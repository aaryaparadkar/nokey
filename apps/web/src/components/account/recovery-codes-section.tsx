import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Download, Icon } from "@/components/sodium/icon";
import { Button } from "@/components/sodium/ui/button";
import { CopyButton } from "@/components/sodium/ui/copy-button";
import {
  Dialog,
  DialogAction,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/sodium/ui/dialog";
import {
  Frame,
  FrameActions,
  FrameBody,
  FrameDescription,
  FrameHeader,
  FrameTitle,
} from "@/components/sodium/ui/frame";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query";

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function RecoveryCodesSection() {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: queryKeys.recoveryCodes,
    queryFn: ({ signal }) => api.recoveryStatus(signal),
  });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);

  const s = status.data;
  const hasCodes = !!s && s.total > 0;

  const generate = async () => {
    const res = await api.generateRecoveryCodes();
    setCodes(res.codes);
    await qc.invalidateQueries({ queryKey: queryKeys.recoveryCodes });
  };

  return (
    <Frame aria-label="Recovery codes">
      <FrameHeader>
        <FrameTitle>Recovery codes</FrameTitle>
        <FrameActions>
          <Button
            size="sm"
            variant={hasCodes ? "secondary" : "primary"}
            onClick={() => setConfirmOpen(true)}
            disabled={!s}
          >
            {hasCodes ? "Generate new codes" : "Generate codes"}
          </Button>
        </FrameActions>
      </FrameHeader>
      <FrameBody>
        <FrameDescription>
          {!s
            ? "Loading"
            : !hasCodes
              ? "One-time codes that sign you in if you lose every passkey. Keep them somewhere safe, apart from your devices."
              : `${s.remaining} of ${s.total} codes left, made ${dateFmt.format(new Date(s.createdAt ?? Date.now()))}. Each works once.`}
        </FrameDescription>
        {hasCodes && s.remaining <= 3 && (
          <p className="type-body-sm text-warn-text">
            You're running low. Generate a new set and store it again.
          </p>
        )}
      </FrameBody>

      {/* Generating is one dialog in two steps: confirm (if it replaces codes), then show them once. */}
      <Dialog
        role="alertdialog"
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        // Forget the codes only once the exit animation ends, so the confirm step doesn't flash.
        onOpenChangeComplete={(open) => !open && setCodes(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {codes ? "Save your recovery codes" : "Generate recovery codes"}
            </DialogTitle>
          </DialogHeader>
          {codes ? (
            <>
              <DialogBody>
                <DialogDescription>
                  This is the only time they're shown. Each one signs you in once.
                </DialogDescription>
                <ol className="type-code grid grid-cols-2 gap-x-6 gap-y-1 bg-well p-3">
                  {codes.map((c) => (
                    <li key={c} className="select-all">
                      {c}
                    </li>
                  ))}
                </ol>
                <div className="flex gap-2">
                  <CopyButton
                    value={codes.join("\n")}
                    label="all codes"
                    showLabel
                    variant="secondary"
                  />
                  <Button size="sm" variant="secondary" onClick={() => download(codes)}>
                    <Icon icon={Download} /> Download
                  </Button>
                </div>
              </DialogBody>
              <DialogFooter>
                <DialogAction>I saved them</DialogAction>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogBody>
                <DialogDescription>
                  {hasCodes
                    ? "Your current codes stop working as soon as the new ones are made."
                    : "You'll see 10 codes once. Have somewhere ready to keep them."}
                </DialogDescription>
              </DialogBody>
              <DialogFooter>
                <DialogClose>Cancel</DialogClose>
                <DialogAction close={false} onAction={generate}>
                  {hasCodes ? "Replace codes" : "Generate codes"}
                </DialogAction>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Frame>
  );
}

function download(codes: string[]) {
  const text = `nokey recovery codes (${location.host})\nEach code works once.\n\n${codes.join("\n")}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "nokey-recovery-codes.txt";
  a.click();
  URL.revokeObjectURL(url);
}
