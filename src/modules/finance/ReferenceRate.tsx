import { useState } from "react";
import { Button } from "@/design/ui";

export function ReferenceRate({ quote, base, apply }: { quote: string; base: string; apply: (value: string) => void }) {
  const [result, setResult] = useState<{ rate: string; date: string; base: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function request() {
    if (!/^[A-Z]{3}$/.test(quote) || !/^[A-Z]{3}$/.test(base)) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch(`https://api.frankfurter.dev/v2/rate/${quote}/${base}`, {
        redirect: "error", signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("Rate unavailable.");
      const { rate, date } = await response.json();
      if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0 ||
          typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Invalid reference rate.");
      const value = rate.toFixed(12).replace(/0+$/, "").replace(/\.$/, "");
      if (!/^\d+(\.\d{1,12})?$/.test(value) || Number(value) <= 0) throw new Error("Rate is outside Base’s precision.");
      setResult({ rate: value, date, base });
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  return <>
    <Button size="sm" variant="ghost" disabled={busy} onClick={() => void request()}>{busy ? "Fetching…" : "Fetch rate"}</Button>
    {error && <span className="faint" role="status">{error}</span>}
    {result?.base === base && <>
      <span className="faint" role="status">{result.rate} · Frankfurter · {result.date}</span>
      <Button size="sm" onClick={() => { apply(result.rate); setResult(null); }}>Apply rate</Button>
    </>}
  </>;
}
