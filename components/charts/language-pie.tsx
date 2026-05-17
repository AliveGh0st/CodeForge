"use client";

import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from "recharts";

const FALLBACK_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
  "#a78bfa",
  "#f472b6",
  "#60a5fa",
  "#34d399",
  "#fbbf24",
];

export interface LanguageDatum {
  language: string;
  fileCount: number;
  /** linguist 升级后用字节；旧记录只有 lines */
  bytes?: number;
  lines: number;
  type?: "programming" | "data" | "markup" | "prose";
  /** GitHub Linguist 官方配色，例如 "#3178c6" for TypeScript */
  color?: string;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

type PieRow = LanguageDatum & { _weight: number };

export function LanguagePieChart({ data }: { data: LanguageDatum[] }) {
  // 兼容旧数据：没有 bytes 就用 lines 做权重，饼图至少能显示
  const normalized: PieRow[] = data.map((d) => ({
    ...d,
    _weight: d.bytes ?? d.lines ?? 0,
  }));
  const top = normalized.slice(0, 8);
  const rest = normalized.slice(8);
  if (rest.length) {
    const restBytes = rest.reduce((a, b) => a + (b.bytes ?? 0), 0);
    const restFiles = rest.reduce((a, b) => a + b.fileCount, 0);
    const restLines = rest.reduce((a, b) => a + b.lines, 0);
    const restWeight = rest.reduce((a, b) => a + b._weight, 0);
    top.push({
      language: "其他",
      bytes: restBytes,
      fileCount: restFiles,
      lines: restLines,
      _weight: restWeight,
    });
  }
  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Pie
          data={top}
          dataKey="_weight"
          nameKey="language"
          cx="50%"
          cy="50%"
          outerRadius={72}
          innerRadius={40}
          paddingAngle={2}
        >
          {top.map((entry, idx) => (
            <Cell
              key={idx}
              fill={entry.color ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length]}
            />
          ))}
        </Pie>
        <Tooltip
          formatter={(_value: number, _name, props) => {
            const d = props.payload as PieRow;
            const parts = [
              d.bytes != null ? formatBytes(d.bytes) : null,
              `${d.fileCount} 文件`,
              `${d.lines.toLocaleString()} 行`,
            ].filter(Boolean);
            return [parts.join(" · "), d.language];
          }}
          contentStyle={{
            backgroundColor: "hsl(var(--popover))",
            border: "1px solid hsl(var(--border))",
            borderRadius: "6px",
          }}
        />
        <Legend wrapperStyle={{ fontSize: "12px" }} />
      </PieChart>
    </ResponsiveContainer>
  );
}
