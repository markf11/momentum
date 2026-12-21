import { PropsWithChildren } from "react";

import type { Session } from "next-auth";

import { SessionProvider } from "./SessionProvider";
import { TanstackQueryProvider } from "./TanstackQueryProvider";
import { ThemeProvider } from "./ThemeProvider";

interface ProvidersProps extends PropsWithChildren {
  session?: Session;
}

export function Providers({ children, session }: ProvidersProps) {
  return (
    <TanstackQueryProvider>
      <ThemeProvider attribute="data-theme" enableSystem={true}>
        <SessionProvider session={session}>{children}</SessionProvider>
      </ThemeProvider>
    </TanstackQueryProvider>
  );
}
