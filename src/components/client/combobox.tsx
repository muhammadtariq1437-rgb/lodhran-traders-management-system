"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronsUpDown, Check, Loader2 } from "lucide-react";
import clsx from "clsx";

export type Option = { value: string; label: string; hint?: string; disabled?: boolean; meta?: unknown };

/**
 * Accessible searchable select (ARIA combobox pattern). Works with a static option list, or with an
 * async `search` callback (debounced) for large lists such as customers and products.
 */
export function Combobox({
  options = [], value, onChange, placeholder = "Search…", search, name, id, disabled, invalid, emptyText = "No matches", className, autoFocus, selectedLabel,
}: {
  options?: Option[]; value: string | null; onChange: (value: string | null, option: Option | null) => void; placeholder?: string;
  search?: (q: string) => Promise<Option[]>; name?: string; id?: string; disabled?: boolean; invalid?: boolean; emptyText?: string; className?: string; autoFocus?: boolean; selectedLabel?: string;
}) {
  const autoId = useId();
  const listId = `${id ?? autoId}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Option[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [knownLabel, setKnownLabel] = useState<string | undefined>(selectedLabel);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => setKnownLabel(selectedLabel), [selectedLabel]);

  useEffect(() => {
    if (!search || !open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try { const r = await search(query); if (!cancelled) setRemote(r); } finally { if (!cancelled) setLoading(false); }
    }, 220);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, open, search]);

  const list = useMemo(() => {
    if (search) return remote ?? [];
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => (o.label + " " + (o.hint ?? "")).toLowerCase().includes(q)) : options;
  }, [options, query, remote, search]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const selected = options.find((o) => o.value === value) ?? remote?.find((o) => o.value === value);
  const display = open ? query : selected?.label ?? (value ? knownLabel ?? "" : "");

  function choose(o: Option) {
    if (o.disabled) return;
    setKnownLabel(o.label);
    onChange(o.value, o);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={wrap} className={clsx("relative", className)}>
      {name && <input type="hidden" name={name} value={value ?? ""} />}
      <input
        ref={input} id={id} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-invalid={invalid || undefined}
        aria-activedescendant={open && list[active] ? `${listId}-${active}` : undefined}
        className={clsx("input pr-8", invalid && "border-danger")} placeholder={placeholder} disabled={disabled} autoFocus={autoFocus} autoComplete="off"
        value={display}
        onFocus={() => { setOpen(true); setActive(0); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, list.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter") { if (open && list[active]) { e.preventDefault(); choose(list[active]); } }
          else if (e.key === "Escape") { setOpen(false); setQuery(""); }
          else if (e.key === "Tab") { setOpen(false); }
        }}
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted">
        {loading ? <Loader2 className="size-4 animate-spin" /> : <ChevronsUpDown className="size-4" />}
      </span>
      {open && (
        <ul id={listId} role="listbox" className="absolute z-50 mt-1 max-h-72 w-full min-w-[240px] overflow-auto rounded-lg border border-line bg-white py-1 text-sm shadow-xl">
          {list.length === 0 && <li className="px-3 py-2 text-muted">{loading ? "Searching…" : emptyText}</li>}
          {list.map((o, i) => (
            <li key={o.value} id={`${listId}-${i}`} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
              onMouseDown={(e) => { e.preventDefault(); choose(o); }} onMouseEnter={() => setActive(i)}
              className={clsx("flex cursor-pointer items-start justify-between gap-2 px-3 py-1.5", i === active && "bg-info-bg", o.disabled && "cursor-not-allowed opacity-50")}>
              <span className="min-w-0">
                <span className="block truncate font-medium text-ink">{o.label}</span>
                {o.hint && <span className="block truncate text-xs text-muted">{o.hint}</span>}
              </span>
              {o.value === value && <Check className="mt-0.5 size-4 shrink-0 text-accent" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
