"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "../playground/arrival.tsx";
import { createKey, deleteKey, type ApiKey } from "./api.ts";
import { timeAgo } from "./time.ts";

const MAX_KEYS = 5;

export interface NewKey {
  id: string;
  key: string;
}

interface KeysProps {
  keys: ApiKey[];
  /** The key just created, while it can still be seen. */
  newKey: NewKey | null;
  onNewKey: (key: NewKey | null) => void;
  onChange: () => Promise<unknown>;
  onError: (error: unknown) => string | null;
}

export function Keys({ keys, newKey, onNewKey, onChange, onError }: KeysProps) {
  const [name, setName] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setIsBusy(true);
    setError(null);
    try {
      await action();
      await onChange();
    } catch (problem) {
      setError(onError(problem));
    } finally {
      setIsBusy(false);
    }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      onNewKey(await createKey(name.trim() || (keys.length ? "New key" : "My first key")));
      setName("");
    });
  }

  function remove(id: string) {
    void run(async () => {
      await deleteKey(id);
      setDeletingId(null);
      if (newKey?.id === id) onNewKey(null);
    });
  }

  return (
    <section aria-labelledby="keys-title">
      <h2 id="keys-title" className="text-[22px] leading-7 font-semibold">
        API keys
      </h2>

      {newKey && <NewKeyBox key={newKey.id} apiKey={newKey.key} onHide={() => onNewKey(null)} />}

      {keys.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2" aria-label="Your keys">
          {keys.map(({ id, name, prefix, lastUsedAt }) => (
            <li key={id} className="flex min-h-15 items-center gap-3 bg-white px-3.5 py-2">
              <div className="min-w-0 flex-1 text-[15px] leading-5">
                {deletingId === id ? (
                  <p className="font-semibold">Delete “{name}”? Apps using it will stop working.</p>
                ) : (
                  <>
                    <p className="font-semibold wrap-anywhere">{name}</p>
                    <p className="text-soft">
                      <span className="font-mono text-[13px]">{prefix}…</span>{" "}
                      {lastUsedAt ? `used ${timeAgo(lastUsedAt)}` : "not used yet"}
                    </p>
                  </>
                )}
              </div>
              {deletingId === id ? (
                <div className="flex shrink-0 gap-3 font-semibold">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => remove(id)}
                    className="h-11 cursor-pointer bg-red px-3 text-white hover:bg-red-deep"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setDeletingId(null)}
                    className="h-11 cursor-pointer underline underline-offset-3 hover:decoration-2"
                  >
                    Keep
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={`Delete ${name}`}
                  onClick={() => setDeletingId(id)}
                  className="h-11 shrink-0 cursor-pointer px-1 font-semibold underline underline-offset-3 hover:decoration-2"
                >
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {keys.length < MAX_KEYS ? (
        <form onSubmit={create} className="mt-3 flex gap-2.5">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={50}
            aria-label="Name for the new key"
            placeholder={keys.length ? "Name, such as Laptop" : "My first key"}
            autoComplete="off"
            className="h-11.5 min-w-0 flex-1 border-2 border-ink bg-white px-3 placeholder:text-soft"
          />
          <button
            type="submit"
            disabled={isBusy}
            className={`h-11.5 shrink-0 cursor-pointer px-4 font-semibold disabled:cursor-default ${keys.length ? "border-2 border-ink hover:bg-white" : "bg-red text-white hover:bg-red-deep"}`}
          >
            Create key
          </button>
        </form>
      ) : (
        <p className="mt-3 text-[15px] leading-5">
          You have {MAX_KEYS} keys, which is the most allowed. Delete one to create another.
        </p>
      )}
      {error && (
        <div className="mt-3">
          <Alert message={error} />
        </div>
      )}
    </section>
  );
}

function NewKeyBox({ apiKey, onHide }: { apiKey: string; onHide: () => void }) {
  const [isCopied, setIsCopied] = useState(false);
  return (
    <div role="status" className="mt-3 border-4 border-ink bg-white p-3.5">
      <p className="text-lg leading-6 font-semibold">
        Your new key. Copy it now: you won’t see it again.
      </p>
      <code className="mt-2 block text-[13.5px] leading-5 wrap-anywhere select-all">{apiKey}</code>
      <div className="mt-2.5 flex gap-4 font-semibold">
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(apiKey);
            setIsCopied(true);
          }}
          className="h-11 cursor-pointer bg-ink px-4 text-white"
        >
          {isCopied ? "Copied" : "Copy key"}
        </button>
        <button
          type="button"
          onClick={onHide}
          className="h-11 cursor-pointer underline underline-offset-3 hover:decoration-2"
        >
          I’ve saved it
        </button>
      </div>
    </div>
  );
}
