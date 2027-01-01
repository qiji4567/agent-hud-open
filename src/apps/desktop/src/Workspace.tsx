import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Hub from "@agent-hud/app/hub";
import base from "@agent-hud/app/hub-style";
import embedded from "./workspace.css?inline";

type Request = (method: string, params?: unknown) => Promise<unknown>;

// Keep the existing Settings navigation and isolate the workspace's element styles.
export default function Workspace({ request }: { request: Request }) {
  const host = useRef<HTMLDivElement>(null);
  const [root, setRoot] = useState<ShadowRoot>();
  useLayoutEffect(() => {
    const el = host.current!;
    setRoot(el.shadowRoot ?? el.attachShadow({ mode: "open" }));
    const sync = () =>
      el.classList.toggle(
        "night",
        document.documentElement.classList.contains("dark"),
      );
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={host} data-agent-hub="">
      {root &&
        createPortal(
          <>
            <style>{base.replaceAll(":root", ":host") + embedded}</style>
            <Hub request={request} />
          </>,
          root,
        )}
    </div>
  );
}
