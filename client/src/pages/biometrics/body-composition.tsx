import { useBackNavigationLabel } from "@/components/navigation/BackNavigationLabel";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { ArrowLeft, Info } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { apiRequest } from "@/lib/queryClient";

type Method = "DEXA" | "BodPod" | "Calipers" | "Smart Scale" | "Other" | "Calculator Estimate";
type Source = "client" | "trainer" | "physician";

interface BodyFatEntry {
  id: number;
  userId: string;
  currentBodyFatPct: string;
  goalBodyFatPct: string | null;
  scanMethod: Method;
  source: Source;
  createdById: string | null;
  notes: string | null;
  recordedAt: string;
  createdAt: string;
  updatedAt: string;
}

export default function BodyCompositionPro() {
  const navigationLabel = useBackNavigationLabel();
  const [, setLocation] = useLocation();
  const [history, setHistory] = useState<BodyFatEntry[]>([]);
  const [historyRange, setHistoryRange] = useState<"1M" | "3M" | "6M" | "12M" | "ALL">("12M");
  const [latestEntry, setLatestEntry] = useState<BodyFatEntry | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const user = getCurrentUser();
  const userId = user?.id;

  useEffect(() => {
    document.title = "Body Composition | My Perfect Meals";
    if (userId) {
      loadLatest();
      loadHistory();
    }
  }, [userId]);

  const loadLatest = async () => {
    if (!userId) return;
    try {
      const data = await apiRequest(`/api/users/${userId}/body-composition/latest`);
      setLatestEntry(data?.entry ?? null);
    } catch (err) {
      console.error("Error loading latest body composition:", err);
    }
  };

  const loadHistory = async () => {
    if (!userId) return;
    setIsLoading(true);
    try {
      const data = await apiRequest(`/api/users/${userId}/body-composition/history`);
      setHistory((data.items || []).filter(
        (entry: BodyFatEntry) => Number(entry.currentBodyFatPct) > 0
      ));
    } catch (err) {
      console.error("Error loading body composition history:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const filteredHistory = useMemo(() => {
    if (historyRange === "ALL") return history;
    
    const now = new Date();
    const months = historyRange === "1M" ? 1 : historyRange === "3M" ? 3 : historyRange === "6M" ? 6 : 12;
    const cutoff = new Date(now.getFullYear(), now.getMonth() - months, now.getDate());
    
    return history.filter((entry) => new Date(entry.recordedAt) >= cutoff);
  }, [history, historyRange]);

  const sourceLabel = (s: Source) => {
    switch (s) {
      case "trainer": return "Trainer";
      case "physician": return "Physician Entry";
      default: return "Self-Reported";
    }
  };


  return (
    <div
      className="min-h-screen p-4 md:p-6 text-white
      bg-gradient-to-br from-black/60 via-orange-600 to-black/80"
    >
      <div className="fixed top-4 left-4 z-50">
        <Button
          onClick={() => setLocation("/macro-counter")}
          className="bg-black/10 blur-none border border-white/20 text-white hover:bg-black/20 rounded-2xl w-10 h-10 p-0"
          aria-label={navigationLabel("Back to Macro Calculator")}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
      </div>

      <div className="max-w-5xl mx-auto space-y-6 pb-24">
        <div className="mt-16 relative isolate text-center rounded-2xl px-6 py-6
          bg-white/5 backdrop-blur-2xl border border-white/10 shadow-xl">
          <span className="absolute inset-0 -z-0 pointer-events-none rounded-2xl
                           bg-gradient-to-r from-white/10 via-transparent to-white/5" />
          <h1 className="relative z-10 text-2xl md:text-2xl font-bold">Body Composition</h1>
          <p className="relative z-10 mt-2 text-white/85 text-md">
            View your body composition measurements and history.
          </p>
        </div>

        {latestEntry && (
          <Card className="relative isolate bg-green-900/20 backdrop-blur-2xl border border-green-400/20 shadow-xl rounded-2xl">
            <CardHeader className="relative z-10 pb-2">
              <CardTitle className="text-white flex items-center gap-2 text-lg">
                <Info className="h-5 w-5 text-green-400" /> Current Body Fat
              </CardTitle>
            </CardHeader>
            <CardContent className="relative z-10 pt-0">
              <div className="flex items-center gap-4">
                <div className="text-2xl font-bold text-white">{latestEntry.currentBodyFatPct}%</div>
                <div className="text-sm text-white/70">
                  <div>Method: {latestEntry.scanMethod}</div>
                  <div>Source: {sourceLabel(latestEntry.source)}</div>
                  <div>Recorded: {new Date(latestEntry.recordedAt).toLocaleDateString()}</div>
                </div>
              </div>
              {latestEntry.goalBodyFatPct && (
                <div className="mt-3 text-white/80 text-sm">
                  Goal: {latestEntry.goalBodyFatPct}%
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <Button
          onClick={() => setLocation("/macro-counter")}
          className="w-full bg-orange-600 text-white"
        >
          Manage body composition in the Macro Calculator
        </Button>

        {history.length > 0 && (
          <Card className="relative isolate bg-black/30 backdrop-blur-md border border-white/10 shadow-xl rounded-2xl">
            <span className="absolute inset-0 -z-0 pointer-events-none rounded-2xl
                             bg-gradient-to-br from-white/10 via-transparent to-white/5" />
            <CardHeader className="relative z-10">
              <CardTitle className="text-white">Measurement History</CardTitle>
              <CardDescription className="text-white/80">
                Your recorded body composition measurements
              </CardDescription>
              <div className="flex flex-wrap gap-2 pt-3">
                {(["1M", "3M", "6M", "12M", "ALL"] as const).map((range) => (
                  <Button
                    key={range}
                    size="sm"
                    variant={historyRange === range ? "default" : "outline"}
                    onClick={() => setHistoryRange(range)}
                    className={historyRange === range 
                      ? "bg-orange-500 text-white border-orange-500" 
                      : "bg-transparent text-white/70 border-white/20"}
                  >
                    {range === "ALL" ? "All" : range}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="relative z-10 space-y-3">
              {isLoading ? (
                <div className="text-white/60 text-sm">Loading...</div>
              ) : filteredHistory.length === 0 ? (
                <div className="text-white/60 text-sm text-center py-4">
                  No measurements in this time range
                </div>
              ) : (
                <>
                  {filteredHistory.map((entry) => (
                    <div key={entry.id} className="p-4 rounded-xl bg-black/25 border border-white/10">
                      <div className="flex items-center justify-between mb-2">
                        <div className="text-white font-semibold">
                          {new Date(entry.recordedAt).toLocaleDateString()}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-white/60 text-sm">{entry.scanMethod}</span>
                          {entry.source !== "client" && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                              {entry.source}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
                        <div>
                          <div className="text-white/60">Body Fat</div>
                          <div className="text-white font-medium">{entry.currentBodyFatPct}%</div>
                        </div>
                        {entry.goalBodyFatPct && (
                          <div>
                            <div className="text-white/60">Goal</div>
                            <div className="text-white">{entry.goalBodyFatPct}%</div>
                          </div>
                        )}
                        {entry.notes && (
                          <div className="col-span-2 sm:col-span-1">
                            <div className="text-white/60">Notes</div>
                            <div className="text-white/80 truncate">{entry.notes}</div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  <div className="text-center text-white/60 text-sm pt-2">
                    Showing {filteredHistory.length} of {history.length} total entries
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        )}
        
      </div>
    </div>
  );
}
