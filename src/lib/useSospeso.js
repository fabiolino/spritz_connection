import { useEffect, useState } from "react";

export async function sospesoCall(action, body = {}, headers = {}) {
  const res = await fetch("/api/create-sumup-checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ action: `sospeso-${action}`, ...body })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Impossible de contacter le serveur. Réessaie.");
  return data;
}

// null pendant le chargement ; { open: false } si la fonction est fermée ou injoignable
export function useSospeso() {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    let on = true;
    sospesoCall("status").catch(() => ({ open: false })).then((s) => on && setStatus(s));
    return () => { on = false; };
  }, []);
  return status;
}
