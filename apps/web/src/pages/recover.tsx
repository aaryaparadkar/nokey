import { type PublicUser, RecoverRequest } from "@nokey/shared";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/sodium/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/sodium/ui/field";
import {
  Frame,
  FrameBody,
  FrameDescription,
  FrameFooter,
  FrameHeader,
  FrameTitle,
} from "@/components/sodium/ui/frame";
import { Input } from "@/components/sodium/ui/input";
import { useSetSessionUser } from "@/hooks/use-session";
import { type ApiError, api } from "@/lib/api";

export function RecoverPage() {
  const navigate = useNavigate();
  const setSessionUser = useSetSessionUser();
  const [code, setCode] = useState("");
  const recover = useMutation<{ user: PublicUser }, ApiError>({
    mutationFn: () => api.recover(RecoverRequest.parse({ code })),
    onSuccess: ({ user }) => {
      setSessionUser(user);
      navigate("/account?recovered=1", { replace: true });
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim()) recover.mutate();
  };

  return (
    <div className="mx-auto max-w-96 space-y-4 py-8">
      <h1 className="type-title">Use a recovery code</h1>
      <form onSubmit={submit}>
        <Frame aria-label="Recovery code">
          <FrameHeader>
            <FrameTitle>Recovery code</FrameTitle>
          </FrameHeader>
          <FrameBody>
            <FrameDescription>
              Lost your passkeys? Enter one of the codes you saved. Each code works once.
            </FrameDescription>
            <Field invalid={!!recover.error}>
              <FieldLabel>Code</FieldLabel>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="XXXXX-XXXXX"
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                autoFocus
              />
              {recover.error ? (
                <FieldError>{recover.error.message}</FieldError>
              ) : (
                <FieldDescription>Dashes, spaces and case don't matter.</FieldDescription>
              )}
            </Field>
            <Button
              type="submit"
              className="w-full"
              pending={recover.isPending}
              disabled={!code.trim()}
            >
              Sign in with code
            </Button>
          </FrameBody>
          <FrameFooter>
            <p className="type-body-sm text-text-2">
              Have your passkey?{" "}
              <Link to="/login" className="text-text-1 underline underline-offset-4">
                Sign in
              </Link>
            </p>
          </FrameFooter>
        </Frame>
      </form>
    </div>
  );
}
