import { useState } from "react";
import { useGetMaintenanceDue } from "@workspace/api-client-react";
import { format, subMonths, addMonths } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckCircle2, XCircle, ChevronLeft, ChevronRight, IndianRupee, Users, AlertCircle, TrendingUp } from "lucide-react";

function fmtCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

function yearMonthStr(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthDisplayLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
}

export default function MaintenanceDue() {
  const [selectedMonth, setSelectedMonth] = useState(() => yearMonthStr(new Date()));
  const [filter, setFilter] = useState<"all" | "due" | "paid">("all");

  const { data, isLoading } = useGetMaintenanceDue({ month: selectedMonth });

  const prevMonth = () =>
    setSelectedMonth((m) => yearMonthStr(subMonths(new Date(m + "-01"), 1)));
  const nextMonth = () => {
    const next = addMonths(new Date(selectedMonth + "-01"), 1);
    if (next <= new Date()) setSelectedMonth(yearMonthStr(next));
  };

  const isCurrentMonth = selectedMonth === yearMonthStr(new Date());

  const filtered = (data?.members ?? []).filter((m) => {
    if (filter === "due") return !m.paid;
    if (filter === "paid") return m.paid;
    return true;
  });

  const collectionRate =
    data && data.totalExpected > 0
      ? Math.round((data.totalCollected / data.totalExpected) * 100)
      : 0;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-serif font-bold text-foreground">Maintenance Due</h1>
          <p className="text-muted-foreground mt-1">Track monthly maintenance collection status.</p>
        </div>
        {/* Month navigator */}
        <div className="flex items-center gap-2 bg-muted/30 border border-border/60 rounded-lg px-3 py-2">
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={prevMonth}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-sm font-semibold min-w-[130px] text-center">
            {monthDisplayLabel(selectedMonth)}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={nextMonth}
            disabled={isCurrentMonth}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="shadow-sm border-border/60">
          <CardHeader className="flex flex-row items-center justify-between pb-1 pt-4 px-4">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Total Members</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent className="px-4 pb-4">
            {isLoading ? <Skeleton className="h-8 w-16" /> : (
              <div className="text-2xl font-bold">{data?.totalMembers ?? 0}</div>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-sm border-border/60">
          <CardHeader className="flex flex-row items-center justify-between pb-1 pt-4 px-4">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Collected</CardTitle>
            <IndianRupee className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent className="px-4 pb-4">
            {isLoading ? <Skeleton className="h-8 w-28" /> : (
              <>
                <div className="text-2xl font-bold text-green-700">{fmtCurrency(data?.totalCollected ?? 0)}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{data?.paidCount ?? 0} paid</div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-sm border-border/60">
          <CardHeader className="flex flex-row items-center justify-between pb-1 pt-4 px-4">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Pending</CardTitle>
            <AlertCircle className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent className="px-4 pb-4">
            {isLoading ? <Skeleton className="h-8 w-28" /> : (
              <>
                <div className="text-2xl font-bold text-destructive">{fmtCurrency(data?.totalDue ?? 0)}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{data?.dueCount ?? 0} due</div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-sm border-border/60">
          <CardHeader className="flex flex-row items-center justify-between pb-1 pt-4 px-4">
            <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Collection Rate</CardTitle>
            <TrendingUp className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent className="px-4 pb-4">
            {isLoading ? <Skeleton className="h-8 w-16" /> : (
              <>
                <div className="text-2xl font-bold text-primary">{collectionRate}%</div>
                <div className="w-full bg-muted rounded-full h-1.5 mt-2">
                  <div
                    className="bg-primary h-1.5 rounded-full transition-all duration-500"
                    style={{ width: `${collectionRate}%` }}
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Filter tabs + table */}
      <Card className="shadow-sm border-border/60">
        <div className="p-4 border-b border-border/40 bg-muted/20 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex gap-2">
            {(["all", "due", "paid"] as const).map((f) => (
              <Button
                key={f}
                size="sm"
                variant={filter === f ? "default" : "outline"}
                className="capitalize text-xs h-8"
                onClick={() => setFilter(f)}
              >
                {f === "all" && `All (${data?.totalMembers ?? 0})`}
                {f === "due" && `Due (${data?.dueCount ?? 0})`}
                {f === "paid" && `Paid (${data?.paidCount ?? 0})`}
              </Button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">
            Expected: <span className="font-semibold text-foreground">{fmtCurrency(data?.totalExpected ?? 0)}</span>
          </span>
        </div>

        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/10 hover:bg-muted/10">
                <TableHead className="font-semibold w-[90px]">Flat</TableHead>
                <TableHead className="font-semibold">Member</TableHead>
                <TableHead className="font-semibold text-right">Monthly Due</TableHead>
                <TableHead className="font-semibold text-right">Paid</TableHead>
                <TableHead className="font-semibold text-right">Balance</TableHead>
                <TableHead className="font-semibold text-center w-[100px]">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-5 w-14" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-36" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-20 ml-auto" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-20 ml-auto" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-20 ml-auto" /></TableCell>
                    <TableCell><Skeleton className="h-6 w-16 mx-auto rounded-full" /></TableCell>
                  </TableRow>
                ))
              ) : filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-12 text-muted-foreground">
                    <div className="flex flex-col items-center gap-2">
                      <CheckCircle2 className="w-8 h-8 text-green-500/60" />
                      <p className="font-medium text-foreground">All members have paid!</p>
                      <p className="text-sm">No outstanding maintenance for {monthDisplayLabel(selectedMonth)}.</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((member) => (
                  <TableRow
                    key={member.id}
                    className={`hover:bg-muted/20 transition-colors ${!member.paid ? "bg-destructive/[0.02]" : ""}`}
                  >
                    <TableCell className="font-mono font-semibold text-sm text-primary">{member.flatNo}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium text-foreground">{member.name}</span>
                        {member.phone && (
                          <span className="text-xs text-muted-foreground">{member.phone}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono text-sm">{fmtCurrency(member.maintenanceAmount)}</TableCell>
                    <TableCell className="text-right font-mono text-sm font-medium text-green-700">
                      {member.amountPaid > 0 ? fmtCurrency(member.amountPaid) : "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono text-sm font-medium">
                      {member.amountDue > 0 ? (
                        <span className="text-destructive">{fmtCurrency(member.amountDue)}</span>
                      ) : (
                        <span className="text-green-700">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-center">
                      {member.paid ? (
                        <Badge className="bg-green-100 text-green-800 border-green-200 hover:bg-green-100 gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Paid
                        </Badge>
                      ) : (
                        <Badge variant="destructive" className="gap-1 opacity-90">
                          <XCircle className="w-3 h-3" /> Due
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
