import { Link, useLocation } from "wouter";
import { useGetMe, useLogout } from "@workspace/api-client-react";
import { BookOpen, LayoutDashboard, Users, ReceiptIndianRupee, FileSpreadsheet, Sparkles, LogOut, Menu, AlertCircle, ArrowRightLeft, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  SidebarRail
} from "@/components/ui/sidebar";
import { getGetMeQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

export default function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { data: user } = useGetMe();
  const logoutMutation = useLogout();
  const queryClient = useQueryClient();

  const handleLogout = () => {
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
      }
    });
  };

  const navItems = [
    { title: "Dashboard", href: "/", icon: LayoutDashboard },
    { title: "Members", href: "/members", icon: Users },
    { title: "Transactions", href: "/transactions", icon: ReceiptIndianRupee },
    { title: "Journal Vouchers", href: "/journal-vouchers", icon: FileSpreadsheet },
    { title: "AI JV Generator", href: "/ai-jv-generator", icon: Sparkles, badge: "New" },
    { title: "Maintenance Due", href: "/maintenance-due", icon: AlertCircle },
    { title: "Import Workflow", href: "/import-workflow", icon: ArrowRightLeft, badge: "New" },
    { title: "Narration Mappings", href: "/narration-mappings", icon: Lock },
  ];

  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full bg-background font-sans">
        <Sidebar className="border-r border-border/50">
          <SidebarHeader className="py-4 px-4 flex items-center justify-start border-b border-border/50">
            <div className="flex items-center gap-3 w-full">
              <div className="bg-primary text-primary-foreground p-1.5 rounded-md">
                <BookOpen className="w-5 h-5" />
              </div>
              <span className="font-serif font-bold text-lg tracking-tight">Passbook ACE</span>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel className="text-muted-foreground text-xs uppercase tracking-wider font-semibold mb-2">
                Menu
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {navItems.map((item) => {
                    const isActive = location === item.href || (location === "/dashboard" && item.href === "/");
                    return (
                      <SidebarMenuItem key={item.title}>
                        <SidebarMenuButton asChild isActive={isActive} tooltip={item.title}>
                          <Link href={item.href} className="flex items-center justify-between w-full font-medium">
                            <div className="flex items-center gap-3">
                              <item.icon className="w-5 h-5" />
                              <span>{item.title}</span>
                            </div>
                            {item.badge && (
                              <span className="bg-accent text-accent-foreground text-[10px] px-1.5 py-0.5 rounded-sm font-bold tracking-wider">
                                {item.badge}
                              </span>
                            )}
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter className="p-4 border-t border-border/50">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <span className="text-sm font-semibold">{user?.name || "Admin"}</span>
                <span className="text-xs text-muted-foreground capitalize">{user?.role}</span>
              </div>
              <Button variant="ghost" size="icon" onClick={handleLogout} className="text-muted-foreground hover:text-foreground hover:bg-muted" title="Logout">
                <LogOut className="w-4 h-4" />
              </Button>
            </div>
          </SidebarFooter>
          <SidebarRail />
        </Sidebar>
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <header className="h-16 flex items-center px-6 border-b border-border/50 bg-card md:hidden shrink-0">
            <SidebarTrigger className="-ml-2 mr-4" />
            <span className="font-serif font-bold">Passbook ACE</span>
          </header>
          <div className="flex-1 overflow-auto p-6 md:p-8 bg-background">
            <div className="mx-auto max-w-6xl w-full">
              {children}
            </div>
          </div>
        </main>
      </div>
    </SidebarProvider>
  );
}