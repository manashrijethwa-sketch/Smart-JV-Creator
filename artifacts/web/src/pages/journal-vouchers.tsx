import { useState } from "react";
import * as XLSX from "xlsx";
import { 
  useListJournalVouchers, 
  useCreateJournalVoucher, 
  useUpdateJournalVoucher, 
  useDeleteJournalVoucher,
  getListJournalVouchersQueryKey
} from "@workspace/api-client-react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Search, MoreHorizontal, Edit, Trash2, Download, Printer } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { useToast } from "@/hooks/use-toast";

const jvSchema = z.object({
  date: z.string().min(1, "Date is required"),
  voucherNo: z.string().min(1, "Voucher number is required"),
  debitAccount: z.string().min(1, "Debit account is required"),
  creditAccount: z.string().min(1, "Credit account is required"),
  narration: z.string().min(1, "Narration is required"),
  amount: z.coerce.number().min(1, "Amount must be > 0"),
});

type JVFormValues = z.infer<typeof jvSchema>;

export default function JournalVouchers() {
  const { data: jvs, isLoading } = useListJournalVouchers();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  
  const createJV = useCreateJournalVoucher();
  const updateJV = useUpdateJournalVoucher();
  const deleteJV = useDeleteJournalVoucher();

  const [search, setSearch] = useState("");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingJV, setEditingJV] = useState<any>(null);
  const [jvToDelete, setJvToDelete] = useState<number | null>(null);

  const form = useForm<JVFormValues>({
    resolver: zodResolver(jvSchema),
    defaultValues: {
      date: format(new Date(), "yyyy-MM-dd"),
      voucherNo: "",
      debitAccount: "",
      creditAccount: "",
      narration: "",
      amount: 0,
    },
  });

  const filteredJVs = jvs?.filter(jv => 
    jv.voucherNo.toLowerCase().includes(search.toLowerCase()) || 
    jv.narration.toLowerCase().includes(search.toLowerCase()) ||
    jv.debitAccount.toLowerCase().includes(search.toLowerCase()) ||
    jv.creditAccount.toLowerCase().includes(search.toLowerCase())
  ) || [];

  const handleOpenCreate = () => {
    setEditingJV(null);
    form.reset({ 
      date: format(new Date(), "yyyy-MM-dd"),
      voucherNo: "",
      debitAccount: "",
      creditAccount: "",
      narration: "",
      amount: 0,
    });
    setIsFormOpen(true);
  };

  const handleOpenEdit = (jv: any) => {
    setEditingJV(jv);
    form.reset({
      date: jv.date,
      voucherNo: jv.voucherNo,
      debitAccount: jv.debitAccount,
      creditAccount: jv.creditAccount,
      narration: jv.narration,
      amount: jv.amount,
    });
    setIsFormOpen(true);
  };

  const onSubmit = (data: JVFormValues) => {
    if (editingJV) {
      updateJV.mutate(
        { id: editingJV.id, data },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getListJournalVouchersQueryKey() });
            toast({ title: "Journal Voucher updated successfully" });
            setIsFormOpen(false);
          },
        }
      );
    } else {
      createJV.mutate(
        { data },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getListJournalVouchersQueryKey() });
            toast({ title: "Journal Voucher created successfully" });
            setIsFormOpen(false);
          },
        }
      );
    }
  };

  const handleDelete = () => {
    if (!jvToDelete) return;
    deleteJV.mutate(
      { id: jvToDelete },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListJournalVouchersQueryKey() });
          toast({ title: "Journal Voucher deleted successfully" });
          setJvToDelete(null);
        },
      }
    );
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
    }).format(amount);
  };

  const formatDate = (dateStr: string) => {
    try {
      return format(new Date(dateStr), "dd/MM/yyyy");
    } catch (e) {
      return dateStr;
    }
  };

  const handleExport = () => {
    const rows = (filteredJVs.length > 0 ? filteredJVs : jvs ?? []).map((jv) => ({
      Date: formatDate(jv.date),
      "Voucher No": jv.voucherNo,
      "Debit Account": jv.debitAccount,
      "Credit Account": jv.creditAccount,
      Narration: jv.narration,
      "Amount (INR)": jv.amount,
      "Source Narration": jv.sourceNarration ?? "",
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows);

    // Column widths
    worksheet["!cols"] = [
      { wch: 12 },
      { wch: 18 },
      { wch: 28 },
      { wch: 28 },
      { wch: 40 },
      { wch: 16 },
      { wch: 44 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Journal Vouchers");

    const filename = `journal_vouchers_${format(new Date(), "yyyy-MM-dd")}.xlsx`;
    XLSX.writeFile(workbook, filename);

    toast({ title: `Exported ${rows.length} voucher${rows.length !== 1 ? "s" : ""} to ${filename}` });
  };

  const handlePrint = () => {
    const printRows = filteredJVs.length > 0 ? filteredJVs : (jvs ?? []);
    const today = format(new Date(), "dd MMMM yyyy");
    const totalAmount = printRows.reduce((sum, jv) => sum + jv.amount, 0);

    const tableRows = printRows.map((jv, i) => `
      <tr class="${i % 2 === 0 ? "even" : ""}">
        <td class="center mono">${i + 1}</td>
        <td class="center mono">${formatDate(jv.date)}</td>
        <td class="center mono bold primary">${jv.voucherNo}</td>
        <td>${jv.debitAccount}</td>
        <td>${jv.creditAccount}</td>
        <td class="narration">${jv.narration}${jv.sourceNarration ? `<br/><span class="source">${jv.sourceNarration}</span>` : ""}</td>
        <td class="right mono bold">₹${jv.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
      </tr>
    `).join("");

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Journal Voucher Register — ${today}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: "Georgia", serif; font-size: 11px; color: #1a1a1a; background: #fff; }
    @page { size: A4 landscape; margin: 15mm 12mm; }

    .page-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1a4a3a; padding-bottom: 10px; margin-bottom: 16px; }
    .org-name { font-size: 20px; font-weight: bold; color: #1a4a3a; letter-spacing: -0.5px; }
    .report-title { font-size: 13px; color: #555; margin-top: 3px; }
    .report-meta { text-align: right; font-size: 10px; color: #666; line-height: 1.6; }
    .report-meta strong { color: #1a1a1a; }

    table { width: 100%; border-collapse: collapse; }
    thead tr { background: #1a4a3a; color: #fff; }
    thead th { padding: 7px 8px; text-align: left; font-size: 10px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; font-family: "Arial", sans-serif; }
    thead th.right { text-align: right; }
    thead th.center { text-align: center; }

    tbody tr { border-bottom: 1px solid #e8e8e8; }
    tbody tr.even { background: #f8fbf9; }
    tbody tr:hover { background: #f0f7f4; }
    td { padding: 6px 8px; vertical-align: top; font-size: 10.5px; line-height: 1.4; }
    td.center { text-align: center; }
    td.right { text-align: right; }
    td.mono { font-family: "Courier New", monospace; }
    td.bold { font-weight: 600; }
    td.primary { color: #1a4a3a; }
    td.narration { max-width: 220px; }
    .source { font-size: 9px; color: #888; text-transform: uppercase; letter-spacing: 0.4px; margin-top: 2px; display: block; }

    tfoot tr { background: #1a4a3a; color: #fff; }
    tfoot td { padding: 8px; font-weight: 700; font-size: 11px; }
    tfoot td.right { text-align: right; font-family: "Courier New", monospace; font-size: 12px; }

    .footer { margin-top: 20px; display: flex; justify-content: space-between; font-size: 9.5px; color: #888; border-top: 1px solid #ddd; padding-top: 8px; }
    .sig-block { margin-top: 40px; display: flex; justify-content: space-between; }
    .sig-line { width: 180px; border-top: 1px solid #333; padding-top: 4px; text-align: center; font-size: 10px; color: #444; }
  </style>
</head>
<body>
  <div class="page-header">
    <div>
      <div class="org-name">Passbook ACE</div>
      <div class="report-title">Journal Voucher Register</div>
    </div>
    <div class="report-meta">
      <div>Printed on: <strong>${today}</strong></div>
      <div>Total entries: <strong>${printRows.length}</strong></div>
      ${search ? `<div>Filter: <strong>${search}</strong></div>` : ""}
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="center" style="width:36px">#</th>
        <th class="center" style="width:88px">Date</th>
        <th class="center" style="width:96px">Voucher No</th>
        <th style="width:140px">Debit Account</th>
        <th style="width:140px">Credit Account</th>
        <th>Narration</th>
        <th class="right" style="width:110px">Amount (INR)</th>
      </tr>
    </thead>
    <tbody>${tableRows}</tbody>
    <tfoot>
      <tr>
        <td colspan="6">Total</td>
        <td class="right">₹${totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
      </tr>
    </tfoot>
  </table>

  <div class="sig-block">
    <div class="sig-line">Prepared By</div>
    <div class="sig-line">Checked By</div>
    <div class="sig-line">Approved By</div>
  </div>

  <div class="footer">
    <span>Passbook ACE — Housing Society Accounting</span>
    <span>Confidential</span>
  </div>
</body>
</html>`;

    const win = window.open("", "_blank", "width=1100,height=750");
    if (!win) {
      toast({ title: "Pop-up blocked", description: "Please allow pop-ups for this site and try again.", variant: "destructive" });
      return;
    }
    win.document.write(html);
    win.document.close();
    win.onload = () => win.print();
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-serif font-bold text-foreground">Journal Vouchers</h1>
          <p className="text-muted-foreground mt-1">Manage complex accounting entries and transfers.</p>
        </div>
        <div className="flex gap-2">
          <Button
            onClick={handlePrint}
            variant="outline"
            className="shrink-0 font-medium"
            disabled={isLoading || (jvs ?? []).length === 0}
          >
            <Printer className="w-4 h-4 mr-2" />
            Print Report
          </Button>
          <Button
            onClick={handleExport}
            variant="outline"
            className="shrink-0 font-medium"
            disabled={isLoading || (jvs ?? []).length === 0}
          >
            <Download className="w-4 h-4 mr-2" />
            Export Excel
          </Button>
          <Button onClick={handleOpenCreate} className="shrink-0 font-medium">
            <Plus className="w-4 h-4 mr-2" />
            New Voucher
          </Button>
        </div>
      </div>

      <Card className="shadow-sm border-border/60">
        <div className="p-4 border-b border-border/40 bg-muted/20">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input 
              placeholder="Search vouchers, accounts, narrations..." 
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-background/50 focus:bg-background transition-colors"
            />
          </div>
        </div>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/10 hover:bg-muted/10">
                <TableHead className="font-semibold text-foreground w-[110px]">Date</TableHead>
                <TableHead className="font-semibold text-foreground w-[120px]">Voucher No</TableHead>
                <TableHead className="font-semibold text-foreground">Debit A/c</TableHead>
                <TableHead className="font-semibold text-foreground">Credit A/c</TableHead>
                <TableHead className="font-semibold text-foreground">Narration</TableHead>
                <TableHead className="font-semibold text-right text-foreground">Amount</TableHead>
                <TableHead className="font-semibold text-right w-[60px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-32" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-48" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-24 ml-auto" /></TableCell>
                    <TableCell><Skeleton className="h-8 w-8 rounded-md ml-auto" /></TableCell>
                  </TableRow>
                ))
              ) : filteredJVs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-12 text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="bg-muted/50 p-3 rounded-full">
                        <Search className="w-6 h-6 text-muted-foreground/70" />
                      </div>
                      <p className="font-medium text-foreground">No vouchers found</p>
                      <p className="text-sm">Try adjusting your search or create a new voucher.</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredJVs.map((jv) => (
                  <TableRow key={jv.id} className="hover:bg-muted/20 align-top">
                    <TableCell className="font-mono text-sm text-muted-foreground py-3">
                      {formatDate(jv.date)}
                    </TableCell>
                    <TableCell className="font-mono font-medium py-3 text-primary">{jv.voucherNo}</TableCell>
                    <TableCell className="py-3">
                      <span className="text-sm text-foreground">{jv.debitAccount}</span>
                    </TableCell>
                    <TableCell className="py-3">
                      <span className="text-sm text-foreground">{jv.creditAccount}</span>
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex flex-col gap-1 max-w-sm">
                        <span className="text-sm">{jv.narration}</span>
                        {jv.sourceNarration && (
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
                            Source: {jv.sourceNarration}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono font-medium py-3">
                      {formatCurrency(jv.amount)}
                    </TableCell>
                    <TableCell className="text-right py-3">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground">
                            <span className="sr-only">Open menu</span>
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-[160px]">
                          <DropdownMenuItem onClick={() => handleOpenEdit(jv)} className="cursor-pointer">
                            <Edit className="mr-2 h-4 w-4" /> Edit Voucher
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setJvToDelete(jv.id)} className="cursor-pointer text-destructive focus:text-destructive focus:bg-destructive/10">
                            <Trash2 className="mr-2 h-4 w-4" /> Delete Voucher
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">{editingJV ? 'Edit Voucher' : 'New Journal Voucher'}</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-4">
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="voucherNo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Voucher No.</FormLabel>
                      <FormControl>
                        <Input placeholder="JV-24-001" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Date</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="debitAccount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Debit Account</FormLabel>
                      <FormControl>
                        <Input placeholder="Account to debit" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="creditAccount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Credit Account</FormLabel>
                      <FormControl>
                        <Input placeholder="Account to credit" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount (₹)</FormLabel>
                    <FormControl>
                      <Input type="number" step="0.01" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="narration"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Narration</FormLabel>
                    <FormControl>
                      <Input placeholder="Details of the entry..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <DialogFooter className="pt-4">
                <Button type="button" variant="outline" onClick={() => setIsFormOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={createJV.isPending || updateJV.isPending}>
                  {editingJV ? 'Save Changes' : 'Create Voucher'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!jvToDelete} onOpenChange={(open) => !open && setJvToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Journal Voucher</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this voucher? This will remove the entry from your ledger.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setJvToDelete(null)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleteJV.isPending}>
              {deleteJV.isPending ? "Deleting..." : "Delete Voucher"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}