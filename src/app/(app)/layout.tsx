import { Suspense, type ReactNode } from "react";
import { AddPaperProvider } from "@/components/add-paper/AddPaperProvider";
import { AccountMenu, AccountMenuSkeleton } from "@/components/shell/AccountMenu";
import { GlobalHeader } from "@/components/shell/GlobalHeader";
import { ToastProvider } from "@/components/ui/toast";
import { requireUser } from "@/lib/auth";

async function Account() {
  const user = await requireUser();
  return <AccountMenu name={user.displayName} email={user.email} />;
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <AddPaperProvider>
        <div className="flex min-h-screen flex-col">
          <GlobalHeader
            account={
              <Suspense fallback={<AccountMenuSkeleton />}>
                <Account />
              </Suspense>
            }
          />
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </div>
      </AddPaperProvider>
    </ToastProvider>
  );
}
