"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Cell,
} from "recharts";

export interface CommitDatum {
  date: string;
  count: number;
}

export interface CommitLabelDatum {
  label: string;
  count: number;
}

const PIE_COLORS: Record<string, string> = {
  修复: "hsl(0 84% 60%)",
  重构: "hsl(221 83% 53%)",
  改进: "hsl(160 84% 39%)",
  性能: "hsl(43 96% 56%)",
  测试: "hsl(262 83% 58%)",
  文档: "hsl(199 89% 48%)",
  依赖: "hsl(188 95% 43%)",
  构建: "hsl(24 95% 53%)",
  样式: "hsl(330 81% 60%)",
  其他: "hsl(var(--muted-foreground))",
};

export function CommitActivityChart({
  data,
  labelData = [],
}: {
  data: CommitDatum[];
  labelData?: CommitLabelDatum[];
}) {
  const [mode, setMode] = useState<"trend" | "labels">("trend");

  const stats = useMemo(() => {
    const total = data.reduce((sum, item) => sum + item.count, 0);
    const peak = data.reduce<CommitDatum | null>((max, item) => {
      if (!max || item.count > max.count) return item;
      return max;
    }, null);
    const avg = data.length ? total / data.length : 0;
    const max = peak?.count ?? 0;
    return { total, peak, avg, max };
  }, [data]);

  const pieTotal = useMemo(
    () => labelData.reduce((sum, item) => sum + item.count, 0),
    [labelData]
  );
  const hasPie = labelData.length > 0 && pieTotal > 0;

  if (!data.length) {
    return <div className="h-[220px] rounded-lg border border-dashed border-border/70 bg-muted/20" />;
  }

  return (
    <div className="rounded-xl border border-border/70 bg-gradient-to-b from-muted/40 to-background p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <span>总提交 {stats.total}</span>
        <span>日均 {stats.avg.toFixed(1)}</span>
        {stats.peak && <span>峰值 {stats.peak.date} · {stats.peak.count}</span>}
        <div className="ml-auto inline-flex rounded-md border border-border/70 bg-background p-0.5">
          <button
            type="button"
            onClick={() => setMode("trend")}
            className={`rounded px-2 py-1 text-[11px] transition-colors ${
              mode === "trend"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            趋势
          </button>
          <button
            type="button"
            onClick={() => hasPie && setMode("labels")}
            disabled={!hasPie}
            className={`rounded px-2 py-1 text-[11px] transition-colors ${
              mode === "labels"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            } ${!hasPie ? "cursor-not-allowed opacity-40" : ""}`}
          >
            标签
          </button>
        </div>
      </div>

      {mode === "trend" || !hasPie ? (
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart data={data} margin={{ top: 12, right: 6, left: -8, bottom: 0 }}>
            <defs>
              <linearGradient id="commitBar" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--chart-2))" stopOpacity={0.95} />
                <stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0.6} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="hsl(var(--border))" opacity={0.55} />

            <XAxis
              dataKey="date"
              stroke="hsl(var(--muted-foreground))"
              fontSize={11}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={18}
            />

            <YAxis
              stroke="hsl(var(--muted-foreground))"
              fontSize={11}
              tickLine={false}
              axisLine={false}
              width={28}
              allowDecimals={false}
            />

            <Tooltip
              cursor={{ fill: "hsl(var(--muted) / 0.35)" }}
              contentStyle={{
                backgroundColor: "hsl(var(--popover))",
                border: "1px solid hsl(var(--border))",
                borderRadius: "10px",
                boxShadow: "0 10px 30px -16px rgba(0,0,0,0.45)",
                padding: "8px 10px",
              }}
              formatter={(value) => [`${value} 次提交`, "数量"]}
              labelFormatter={(label) => `日期 ${label}`}
            />

            <ReferenceLine
              y={Number(stats.avg.toFixed(2))}
              stroke="hsl(var(--muted-foreground))"
              strokeDasharray="3 3"
              strokeOpacity={0.6}
              ifOverflow="extendDomain"
            />

            <Bar dataKey="count" radius={[8, 8, 3, 3]} barSize={20} fill="url(#commitBar)">
              {data.map((entry, index) => (
                <Cell
                  key={`${entry.date}-${index}`}
                  fill={entry.count === stats.max ? "hsl(var(--chart-3))" : "url(#commitBar)"}
                />
              ))}
            </Bar>

            <Line
              type="monotone"
              dataKey="count"
              stroke="hsl(var(--chart-2))"
              strokeWidth={2}
              dot={{ r: 2.5, fill: "hsl(var(--chart-2))" }}
              activeDot={{ r: 4 }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      ) : (
        <ResponsiveContainer width="100%" height={220}>
          <PieChart>
            <Tooltip
              contentStyle={{
                backgroundColor: "hsl(var(--popover))",
                border: "1px solid hsl(var(--border))",
                borderRadius: "10px",
                boxShadow: "0 10px 30px -16px rgba(0,0,0,0.45)",
                padding: "8px 10px",
              }}
              formatter={(value, name) => [`${value} 条`, name]}
            />
            <Legend verticalAlign="middle" align="right" layout="vertical" iconType="circle" />
            <Pie
              data={labelData}
              dataKey="count"
              nameKey="label"
              innerRadius={48}
              outerRadius={78}
              cx="38%"
              cy="50%"
              paddingAngle={2}
            >
              {labelData.map((item) => (
                <Cell key={item.label} fill={PIE_COLORS[item.label] ?? "hsl(var(--chart-4))"} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
