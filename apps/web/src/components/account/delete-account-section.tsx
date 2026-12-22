import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/sodium/ui/button";
import {
  Dialog,
  DialogAction,
  DialogBody,
  DialogClose,
  DialogConfirmField,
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
import { toast } from "@/components/sodium/ui/toast";
import { api } from "@/lib/api";
import { queryKeys } from "@/lib/query";

export function DeleteAccountSection({ handle }: { handle: string | null }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const confirmText = handle ?? "delete my account";
  return (
    <Frame aria-label="Delete account">
      <FrameHeader>
        <FrameTitle>Delete account</FrameTitle>
        <FrameActions>
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Delete account
          </Button>
        </FrameActions>
      </FrameHeader>
      <FrameBody>
        <FrameDescription>
          Removes your account, passkeys, recovery codes, sessions and every paste you made. Pastes
          you made while signed out aren't linked to you and stay.
        </FrameDescription>
      </FrameBody>
      <Dialog role="alertdialog" confirmText={confirmText} open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete account</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogDescription>
              This can't be undone. Your pastes stop working for everyone with the link.
            </DialogDescription>
            <DialogConfirmField />
          </DialogBody>
          <DialogFooter>
            <DialogClose>Keep account</DialogClose>
            <DialogAction
              variant="destructive"
              onAction={async () => {
                await api.deleteAccount();
                qc.clear();
                qc.setQueryData(queryKeys.session, null);
                toast.success("Account deleted");
                navigate("/", { replace: true });
              }}
            >
              Delete account
            </DialogAction>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Frame>
  );
}
