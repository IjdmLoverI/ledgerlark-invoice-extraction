"use client";

import { useActionState, useState, useTransition } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import {
  createWorkspaceAction,
  type FormState,
  inviteAction,
  removeMemberAction,
  renameWorkspaceAction,
  updateRoleAction,
} from "./actions";

function Message({ state }: { state: FormState }) {
  if (!state) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={state.error ? "text-sm text-bad" : "text-sm text-ok"}>
      {state.error ?? state.ok}
    </p>
  );
}

export function InviteForm() {
  const [state, action] = useActionState<FormState, FormData>(inviteAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
        <Field label="Email" htmlFor="invite-email">
          <Input id="invite-email" name="email" type="email" required placeholder="colleague@company.test" />
        </Field>
        <Field label="Role" htmlFor="invite-role">
          <Select id="invite-role" name="role" defaultValue="member">
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </Select>
        </Field>
        <SubmitButton pendingLabel="Sending…">Send invite</SubmitButton>
      </div>
      <Message state={state} />
    </form>
  );
}

export function MemberControls({
  memberId,
  role,
  name,
  canEdit,
}: {
  memberId: string;
  role: string;
  name: string;
  canEdit: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<FormState>(undefined);
  if (!canEdit) return <span className="text-sm capitalize text-body">{role}</span>;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <label htmlFor={`role-${memberId}`} className="sr-only">
        Role for {name}
      </label>
      <Select
        id={`role-${memberId}`}
        value={role}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as "member" | "admin" | "owner";
          startTransition(async () => setState(await updateRoleAction(memberId, next)));
        }}
        className="h-8 w-28 py-0"
      >
        <option value="member">Member</option>
        <option value="admin">Admin</option>
        <option value="owner">Owner</option>
      </Select>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => startTransition(async () => setState(await removeMemberAction(memberId)))}
      >
        Remove
      </Button>
      <Message state={state} />
    </div>
  );
}

export function RenameWorkspaceForm({ name }: { name: string }) {
  const [state, action] = useActionState<FormState, FormData>(renameWorkspaceAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Field label="Workspace name" htmlFor="workspace-name">
            <Input id="workspace-name" name="name" defaultValue={name} maxLength={80} required />
          </Field>
        </div>
        <SubmitButton variant="secondary" pendingLabel="Saving…">
          Rename
        </SubmitButton>
      </div>
      <Message state={state} />
    </form>
  );
}

export function CreateWorkspaceForm() {
  const [state, action] = useActionState<FormState, FormData>(createWorkspaceAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Field
            label="New workspace"
            htmlFor="new-workspace"
            hint="For a second company or a client you process documents for."
          >
            <Input id="new-workspace" name="name" maxLength={80} required placeholder="Northfield Holdings" />
          </Field>
        </div>
        <SubmitButton variant="secondary" pendingLabel="Creating…">
          Create
        </SubmitButton>
      </div>
      <Message state={state} />
    </form>
  );
}
