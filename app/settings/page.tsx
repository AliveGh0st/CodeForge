import { SettingsForm } from "./settings-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  hasApiKeyConfigured,
  getBaseUrlSetting,
  getModelSetting,
} from "@/app/actions/settings";
import { getSetting } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const hasKey = await hasApiKeyConfigured();
  const hasPat = !!(await getSetting("github_pat"));
  const baseUrl = await getBaseUrlSetting();
  const model = await getModelSetting();

  return (
    <div className="container py-10 max-w-2xl">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">设置</h1>
        <p className="text-muted-foreground mt-1">配置 API Key 和外部集成</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Anthropic API Key</CardTitle>
        </CardHeader>
        <CardContent>
          <SettingsForm
            hasKey={hasKey}
            hasPat={hasPat}
            baseUrl={baseUrl}
            model={model}
          />
        </CardContent>
      </Card>
    </div>
  );
}
