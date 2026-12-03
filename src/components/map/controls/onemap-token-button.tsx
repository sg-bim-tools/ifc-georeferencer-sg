import { LockClosedIcon } from "@radix-ui/react-icons";
import { useState } from "react";
import {
  Button as AriaButton,
  Dialog,
  DialogTrigger,
  Input,
  Label,
  Link,
  Popover,
  Text,
  TextField,
} from "react-aria-components";
import { Button } from "../../input/button";
import { FIELD_LABEL, LINK } from "../../ui-classes";

const REGISTER_URL = "https://www.onemap.gov.sg/apidocs/register";

interface OneMapTokenButtonProps {
  token: string;
  onChange: (token: string) => void;
}

/**
 * Paste / clear the user's OneMap API token. The token lives only in this
 * browser (localStorage, via the caller's sticky state) and is sent only
 * to OneMap's search API. The input is masked.
 */
export function OneMapTokenButton({ token, onChange }: OneMapTokenButtonProps) {
  const hasToken = token.trim().length > 0;
  return (
    <DialogTrigger>
      <AriaButton
        aria-label={hasToken ? "OneMap token (set)" : "OneMap token"}
        className={`flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none transition-colors duration-150 hover:bg-slate-100 dark:hover:bg-slate-800 aria-expanded:bg-slate-200 dark:aria-expanded:bg-slate-700 data-focus-visible:ring-2 data-focus-visible:ring-accent-600 dark:data-focus-visible:ring-accent-400 ${hasToken ? "text-accent-700 dark:text-accent-400" : "text-slate-400 dark:text-slate-500"}`}
      >
        <LockClosedIcon />
      </AriaButton>
      <Popover
        placement="bottom start"
        className="motion-popover w-72 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-md outline-none"
      >
        <Dialog className="outline-none" aria-label="OneMap token">
          {({ close }) => (
            <TokenForm
              token={token}
              onSave={(next) => {
                onChange(next);
                close();
              }}
            />
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

interface TokenFormProps {
  token: string;
  onSave: (token: string) => void;
}

/**
 * No <form> element and no submit: browsers offer to save a masked field
 * as a password mainly on form submission. The data-* attributes opt out
 * of 1Password, LastPass and Bitwarden autofill.
 */
function TokenForm({ token, onSave }: TokenFormProps) {
  const [draft, setDraft] = useState(token);
  return (
    <div className="flex flex-col gap-2">
      <TextField type="password" value={draft} onChange={setDraft}>
        <Label className={FIELD_LABEL}>
          OneMap token
        </Label>
        <Input
          autoFocus
          autoComplete="off"
          spellCheck={false}
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              onSave(draft.trim());
            }
          }}
          className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 font-mono text-xs outline-none focus:border-accent-600 dark:focus:border-accent-400 focus:ring-1 focus:ring-accent-600 dark:focus:ring-accent-400"
        />
        <Text
          slot="description"
          className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400"
        >
          Stored only in this browser.{" "}
          <Link
            href={REGISTER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK}
          >
            Get a token
          </Link>
        </Text>
      </TextField>
      <div className="flex items-center justify-end gap-2 pt-1">
        {token.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onPress={() => {
              onSave("");
            }}
          >
            Clear
          </Button>
        )}
        <Button
          variant="primary"
          size="sm"
          onPress={() => {
            onSave(draft.trim());
          }}
        >
          Save
        </Button>
      </div>
    </div>
  );
}
