import type { Session } from "next-auth";
import { connection } from "next/server";

import { Providers } from "@/components/providers";

import { getSingleUserSession } from "@/lib/auth/single-user";
import { isSingleUserModeEnabled } from "@/lib/auth/single-user-config";

import "./globals.css";
import { metadata as baseMetadata } from "./metadata";

export const metadata = baseMetadata;

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  let singleUserSession: Session | null = null;

  if (isSingleUserModeEnabled()) {
    // Passwordless installs resolve their user at request time, never during
    // static generation.
    await connection();
    singleUserSession = await getSingleUserSession();
  }

  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <body className="flex h-full flex-col bg-background antialiased">
        <Providers session={singleUserSession ?? undefined}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
