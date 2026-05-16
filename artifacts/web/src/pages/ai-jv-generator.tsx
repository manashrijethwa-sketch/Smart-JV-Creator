import { useState, useRef } from "react";
import { usePredictJournalVouchers, useBulkCreateJournalVouchers, BankStatementRow, PredictedJVEntry } from "@workspace/api-client-react";
import { useLocation } from "wouter";
import { Upload, FileSpreadsheet, Sparkles, CheckCircle2, ChevronRight, AlertCircle, Save, Trash2 } from "lucide-react";
import { format } from "date-fns";

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

type Step = 1 | 2 | 3 | 4;

export default function AIJVGenerator() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [currentStep, setCurrentStep] = useState<Step>(1);
  const [isUploading, setIsUploading] = useState(false);
  const [rawRows, setRawRows] = useState<BankStatementRow[]>([]);
  const [predictedEntries, setPredictedEntries] = useState<PredictedJVEntry[]>([]);

  const predictJVs = usePredictJournalVouchers();
  const bulkCreateJVs = useBulkCreateJournalVouchers();

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      // Use raw fetch with credentials for file upload
      const response = await fetch("/api/upload/bank-statement", {
        method: "POST",
        body: formData,
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Failed to process file");
      }

      const data = await response.json();
      if (data.rows && data.rows.length > 0) {
        // Map raw data to BankStatementRow format
        const parsedRows = data.rows.map((r: any) => ({
          date: r.date,
          narration: r.narration,
          amount: r.amount,
          type: r.type,
        }));
        setRawRows(parsedRows);
        setCurrentStep(2);
        toast({ title: `Extracted ${parsedRows.length} rows successfully` });
      } else {
        toast({ title: "No valid rows found in file", variant: "destructive" });
      }
    } catch (err) {
      toast({ title: "Error uploading file", variant: "destructive" });
      console.error(err);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handlePredict = () => {
    predictJVs.mutate(
      { data: { rows: rawRows } },
      {
        onSuccess: (data) => {
          setPredictedEntries(data as unknown as PredictedJVEntry[]); // Ensure type matches what comes back
          setCurrentStep(3);
          toast({ title: "AI prediction complete" });
        },
        onError: () => {
          toast({ title: "Failed to predict entries", variant: "destructive" });
        }
      }
    );
  };

  const handleEntryChange = (index: number, field: keyof PredictedJVEntry, value: string | number) => {
    const updated = [...predictedEntries];
    updated[index] = { ...updated[index], [field]: value };
    setPredictedEntries(updated);
  };

  const handleDeleteEntry = (index: number) => {
    const updated = [...predictedEntries];
    updated.splice(index, 1);
    setPredictedEntries(updated);
  };

  const handleSaveAll = () => {
    if (predictedEntries.length === 0) return;

    bulkCreateJVs.mutate(
      { data: { vouchers: predictedEntries } },
      {
        onSuccess: () => {
          toast({ title: `Saved ${predictedEntries.length} journal vouchers successfully` });
          setLocation("/journal-vouchers");
        },
        onError: () => {
          toast({ title: "Failed to save vouchers", variant: "destructive" });
        }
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

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-serif font-bold text-foreground flex items-center gap-3">
          <Sparkles className="w-8 h-8 text-primary" />
          AI Journal Generator
        </h1>
        <p className="text-muted-foreground mt-1">Upload a bank statement and let AI predict the journal entries.</p>
      </div>

      {/* Stepper */}
      <div className="flex items-center justify-between relative max-w-3xl mx-auto mb-12">
        <div className="absolute left-0 top-1/2 -translate-y-1/2 w-full h-1 bg-muted -z-10 rounded-full"></div>
        <div className={`absolute left-0 top-1/2 -translate-y-1/2 h-1 bg-primary -z-10 rounded-full transition-all duration-500`} style={{ width: `${((currentStep - 1) / 2) * 100}%` }}></div>
        
        {[
          { step: 1, label: "Upload" },
          { step: 2, label: "Review Data" },
          { step: 3, label: "Edit & Save" }
        ].map((s) => (
          <div key={s.step} className="flex flex-col items-center bg-background px-4">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm transition-colors border-2 ${
              currentStep === s.step 
                ? "bg-primary text-primary-foreground border-primary" 
                : currentStep > s.step 
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-muted-foreground/30"
            }`}>
              {currentStep > s.step ? <CheckCircle2 className="w-5 h-5" /> : s.step}
            </div>
            <span className={`text-xs mt-2 font-medium ${currentStep >= s.step ? "text-foreground" : "text-muted-foreground"}`}>
              {s.label}
            </span>
          </div>
        ))}
      </div>

      {/* Step 1: Upload */}
      {currentStep === 1 && (
        <Card className="max-w-2xl mx-auto border-dashed border-2 border-border/60">
          <CardContent className="pt-6 pb-12 flex flex-col items-center text-center">
            <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mb-6">
              <FileSpreadsheet className="w-10 h-10 text-primary" />
            </div>
            <h3 className="text-xl font-bold font-serif mb-2">Upload Bank Statement</h3>
            <p className="text-muted-foreground mb-8 max-w-md">
              Upload your bank statement in Excel format (.xlsx, .xls). We will extract the transactions and prepare them for analysis.
            </p>
            <Input 
              type="file" 
              accept=".xlsx,.xls" 
              className="hidden" 
              ref={fileInputRef}
              onChange={handleFileUpload}
            />
            <Button 
              size="lg" 
              className="font-medium px-8" 
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
            >
              {isUploading ? "Processing File..." : (
                <>
                  <Upload className="w-5 h-5 mr-2" />
                  Select Excel File
                </>
              )}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Review Raw Data */}
      {currentStep === 2 && (
        <Card className="shadow-sm border-border/60">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/40 bg-muted/20 pb-4">
            <div>
              <CardTitle className="font-serif">Extracted Bank Transactions</CardTitle>
              <CardDescription>Review the raw data before generating journal entries.</CardDescription>
            </div>
            <div className="flex items-center gap-3">
              <Button variant="outline" onClick={() => setCurrentStep(1)}>Back to Upload</Button>
              <Button onClick={handlePredict} disabled={predictJVs.isPending}>
                <Sparkles className="w-4 h-4 mr-2" />
                {predictJVs.isPending ? "Predicting..." : "Predict JV Entries"}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="max-h-[600px] overflow-auto">
              <Table>
                <TableHeader className="sticky top-0 bg-background z-10">
                  <TableRow>
                    <TableHead className="w-[120px]">Date</TableHead>
                    <TableHead>Bank Narration</TableHead>
                    <TableHead className="w-[100px] text-center">Type</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rawRows.map((row, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-mono text-sm">{formatDate(row.date)}</TableCell>
                      <TableCell className="font-medium">{row.narration}</TableCell>
                      <TableCell className="text-center">
                        <span className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded ${
                          row.type === 'credit' || row.type === 'CR' 
                            ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' 
                            : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                        }`}>
                          {row.type || 'N/A'}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-mono font-medium">{formatCurrency(row.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Edit & Save Predictions */}
      {currentStep === 3 && (
        <Card className="shadow-sm border-border/60">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border/40 bg-muted/20 pb-4">
            <div>
              <CardTitle className="font-serif">Review & Edit Predicted Entries</CardTitle>
              <CardDescription>Make adjustments before saving to the ledger.</CardDescription>
            </div>
            <div className="flex items-center gap-3">
              <Button variant="outline" onClick={() => setCurrentStep(2)}>Back to Data</Button>
              <Button onClick={handleSaveAll} disabled={bulkCreateJVs.isPending || predictedEntries.length === 0}>
                <Save className="w-4 h-4 mr-2" />
                {bulkCreateJVs.isPending ? "Saving..." : `Save ${predictedEntries.length} Entries`}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {predictedEntries.length === 0 ? (
              <div className="p-12 text-center text-muted-foreground">
                <AlertCircle className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p>No valid entries to save. All rows were deleted.</p>
              </div>
            ) : (
              <div className="max-h-[700px] overflow-auto">
                <Table>
                  <TableHeader className="sticky top-0 bg-background z-10">
                    <TableRow>
                      <TableHead className="w-[140px]">Date</TableHead>
                      <TableHead className="w-[140px]">Voucher No</TableHead>
                      <TableHead className="w-[160px]">Debit A/C</TableHead>
                      <TableHead className="w-[160px]">Credit A/C</TableHead>
                      <TableHead>Narration</TableHead>
                      <TableHead className="w-[120px] text-right">Amount</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {predictedEntries.map((entry, i) => {
                      const needsReview = entry.debitAccount === "Miscellaneous Expense";
                      return (
                        <TableRow key={i} className={`align-top ${needsReview ? "bg-amber-50/50 dark:bg-amber-950/20" : ""}`}>
                          <TableCell className="p-2">
                            <Input 
                              type="date" 
                              value={entry.date} 
                              onChange={(e) => handleEntryChange(i, "date", e.target.value)}
                              className="h-8 text-xs font-mono"
                            />
                          </TableCell>
                          <TableCell className="p-2">
                            <Input 
                              value={entry.voucherNo} 
                              onChange={(e) => handleEntryChange(i, "voucherNo", e.target.value)}
                              className="h-8 text-xs font-mono"
                            />
                          </TableCell>
                          <TableCell className="p-2">
                            <div className="relative">
                              <Input 
                                value={entry.debitAccount} 
                                onChange={(e) => handleEntryChange(i, "debitAccount", e.target.value)}
                                className={`h-8 text-xs ${needsReview ? "border-amber-400 focus-visible:ring-amber-400" : ""}`}
                              />
                              {needsReview && (
                                <AlertCircle className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-amber-500" />
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="p-2">
                            <Input 
                              value={entry.creditAccount} 
                              onChange={(e) => handleEntryChange(i, "creditAccount", e.target.value)}
                              className="h-8 text-xs"
                            />
                          </TableCell>
                          <TableCell className="p-2">
                            <div className="flex flex-col gap-1">
                              <Input 
                                value={entry.narration} 
                                onChange={(e) => handleEntryChange(i, "narration", e.target.value)}
                                className="h-8 text-xs"
                              />
                              <span className="text-[10px] text-muted-foreground line-clamp-1 italic px-1">
                                Bank: {entry.sourceNarration}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="p-2">
                            <Input 
                              type="number"
                              value={entry.amount} 
                              onChange={(e) => handleEntryChange(i, "amount", parseFloat(e.target.value))}
                              className="h-8 text-xs text-right font-mono"
                            />
                          </TableCell>
                          <TableCell className="p-2 text-right">
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-8 w-8 text-muted-foreground hover:text-destructive"
                              onClick={() => handleDeleteEntry(i)}
                              title="Remove entry"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}