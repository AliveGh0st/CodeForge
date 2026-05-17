"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

function normalizeLabel(text: string): string {
  return text
    .replace(/[\s\[\]\(\){}【】（）]/g, "")
    .trim()
    .toLowerCase();
}

/**
 * Parse mermaid source to build a nodeId→displayLabel mapping.
 * e.g. "界面层[Web界面]" → { "界面层": "Web界面" }
 */
function parseMermaidIdToLabel(mermaidSrc: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /([\w一-鿿]+)\s*[\[(\[{]+([^\])\]}]+)/g;
  let m;
  while ((m = re.exec(mermaidSrc)) !== null) {
    const id = m[1].trim();
    const label = m[2].replace(/[(\[{)\]}]+$/g, "").trim();
    if (id && label && id !== label) map.set(id, label);
  }
  return map;
}

function applyNodeColorsToSvg(
  svg: string,
  nodeColors?: Record<string, string>,
  mermaidSrc?: string,
): string {
  if (!nodeColors || Object.keys(nodeColors).length === 0) return svg;

  const idToLabel = mermaidSrc ? parseMermaidIdToLabel(mermaidSrc) : new Map<string, string>();
  console.log("[component-graph] idToLabel mapping:", Object.fromEntries(idToLabel));

  const parser = new DOMParser();
  const doc = parser.parseFromString(svg, "image/svg+xml");

  const colorMap = new Map<string, string>();
  for (const [label, color] of Object.entries(nodeColors)) {
    if (!color) continue;
    colorMap.set(normalizeLabel(label), color);
    const displayLabel = idToLabel.get(label);
    if (displayLabel) colorMap.set(normalizeLabel(displayLabel), color);
  }
  console.log("[component-graph] colorMap keys:", [...colorMap.keys()]);

  const nodeEls = Array.from(doc.querySelectorAll("g.node"));
  console.log("[component-graph] SVG g.node count:", nodeEls.length);

  if (nodeEls.length === 0) {
    const allGs = Array.from(doc.querySelectorAll("g[class]"));
    console.log(
      "[component-graph] no g.node found. all g[class]:",
      allGs.map((g) => g.getAttribute("class"))
    );
  }

  for (const node of nodeEls) {
    const tspans = Array.from(node.querySelectorAll("text tspan"));
    let rawText =
      tspans.length > 0
        ? tspans.map((t) => t.textContent ?? "").join("")
        : node.querySelector("text")?.textContent ?? "";
    if (!rawText) {
      const fo = node.querySelector("foreignObject");
      if (fo) rawText = fo.textContent?.trim() ?? "";
    }
    if (!rawText) {
      const nodeId = node.getAttribute("id") ?? "";
      const idMatch = nodeId.match(/flowchart-(.+?)-\d+$/);
      if (idMatch) {
        const mermaidId = idMatch[1];
        rawText = idToLabel.get(mermaidId) ?? mermaidId;
      }
    }
    const nodeKey = normalizeLabel(rawText);
    let color = colorMap.get(nodeKey);
    if (!color && nodeKey) {
      for (const [k, v] of colorMap.entries()) {
        if (nodeKey.includes(k) || k.includes(nodeKey)) {
          color = v;
          break;
        }
      }
    }
    console.log(
      "[component-graph] node text:", JSON.stringify(rawText),
      "| normalized:", JSON.stringify(nodeKey),
      "| color:", color ?? "NO MATCH"
    );
    if (!color) continue;

    const shapes = node.querySelectorAll("rect, circle, ellipse, polygon, path");
    shapes.forEach((shape) => {
      shape.setAttribute("fill", color);
      shape.setAttribute("stroke", color);
      shape.setAttribute("fill-opacity", "0.45");
      shape.setAttribute("stroke-opacity", "0.95");
      shape.setAttribute("style", `fill: ${color} !important; stroke: ${color} !important;`);
    });
  }

  return doc.documentElement.outerHTML;
}

function forceMermaidDirection(mermaid: string, direction?: "LR" | "TD"): string {
  if (!direction) return mermaid;
  const src = mermaid.trim();
  if (!src) return mermaid;
  if (/^graph\s+/i.test(src)) {
    return src.replace(/^graph\s+\w+/i, `graph ${direction}`);
  }
  if (/^flowchart\s+/i.test(src)) {
    return src.replace(/^flowchart\s+\w+/i, `flowchart ${direction}`);
  }
  return `graph ${direction}\n${src}`;
}

export function ProjectComponentGraph({
  mermaid,
  nodeColors,
  forceDirection,
  renderMode = "interactive",
}: {
  mermaid: string;
  nodeColors?: Record<string, string>;
  forceDirection?: "LR" | "TD";
  renderMode?: "interactive" | "image";
}) {
  const defaultScale = 1.6;
  const rawId = useId();
  const graphId = useMemo(() => `component-graph-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`, [rawId]);
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [scale, setScale] = useState(defaultScale);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [hovering, setHovering] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const offsetStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    let cancelled = false;

    async function renderGraph() {
      if (!mermaid.trim()) {
        setSvg("");
        setError("暂无组件图数据");
        return;
      }

      try {
        const mod = await import("mermaid");
        const mermaidApi = mod.default;
        const normalizedMermaid = forceMermaidDirection(mermaid, forceDirection);
        mermaidApi.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "neutral",
          fontSize: 14,
          fontFamily:
            '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Source Han Sans SC", "Segoe UI", sans-serif',
          flowchart: {
            nodeSpacing: 30,
            rankSpacing: 40,
            padding: 12,
            useMaxWidth: false,
          },
        });

        const { svg: rendered } = await mermaidApi.render(graphId, normalizedMermaid);
        if (cancelled) return;
        setSvg(applyNodeColorsToSvg(rendered, nodeColors, normalizedMermaid));
        setError(null);
        setScale(defaultScale);
        setOffset({ x: 0, y: 0 });
      } catch (err) {
        if (cancelled) return;
        setSvg("");
        setError(err instanceof Error ? err.message : String(err));
      }
    }

    renderGraph();

    return () => {
      cancelled = true;
    };
  }, [graphId, mermaid, nodeColors, forceDirection]);

  useEffect(() => {
    if (renderMode !== "interactive") return;
    if (!hovering) return;
    const body = document.body;
    const previousOverflowY = body.style.overflowY;
    body.style.overflowY = "hidden";

    return () => {
      body.style.overflowY = previousOverflowY;
    };
  }, [hovering, renderMode]);

  if (error) {
    return (
      <div className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
        组件图渲染失败：{error}
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
        正在生成组件图...
      </div>
    );
  }

  const onMouseDown: React.MouseEventHandler<HTMLDivElement> = (e) => {
    if (renderMode !== "interactive") return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    offsetStartRef.current = { ...offset };
  };

  const onMouseMove: React.MouseEventHandler<HTMLDivElement> = (e) => {
    if (renderMode !== "interactive") return;
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setOffset({
      x: offsetStartRef.current.x + dx,
      y: offsetStartRef.current.y + dy,
    });
  };

  const stopDragging = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const onWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    if (renderMode !== "interactive") return;
    e.preventDefault();
    const direction = e.deltaY > 0 ? -0.1 : 0.1;
    setScale((prev) => {
      const next = prev + direction;
      if (next < 0.4) return 0.4;
      if (next > 2.5) return 2.5;
      return Number(next.toFixed(2));
    });
  };

  const zoomIn = () => setScale((prev) => Math.min(2.5, Number((prev + 0.1).toFixed(2))));
  const zoomOut = () => setScale((prev) => Math.max(0.4, Number((prev - 0.1).toFixed(2))));
  const resetView = () => {
    setScale(defaultScale);
    setOffset({ x: 0, y: 0 });
  };

  if (renderMode === "image") {
    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return (
      <div className="rounded-md border bg-background p-4 overflow-x-auto">
        <img
          src={svgDataUrl}
          alt="步骤图"
          className="mx-auto block max-w-full h-auto"
          draggable={false}
        />
      </div>
    );
  }

  return (
    <div className="rounded-md border bg-background">
      <div className="flex items-center justify-end gap-1 border-b px-2 py-1.5 text-xs text-muted-foreground">
        <button
          type="button"
          className="rounded border px-1.5 py-0.5 hover:bg-muted"
          onClick={zoomOut}
          title="缩小"
        >
          -
        </button>
        <span className="min-w-10 text-center">{Math.round(scale * 100)}%</span>
        <button
          type="button"
          className="rounded border px-1.5 py-0.5 hover:bg-muted"
          onClick={zoomIn}
          title="放大"
        >
          +
        </button>
        <button
          type="button"
          className="ml-1 rounded border px-2 py-0.5 hover:bg-muted"
          onClick={resetView}
        >
          重置
        </button>
      </div>

      <div
        className={`h-[520px] overflow-hidden ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => {
          stopDragging();
          setHovering(false);
        }}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={stopDragging}
        onWheel={onWheel}
      >
        <div
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            transformOrigin: "top left",
            width: "fit-content",
          }}
          className="p-3 select-none [&_svg]:h-auto [&_svg]:min-w-[640px] [&_svg]:w-full"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
    </div>
  );
}
