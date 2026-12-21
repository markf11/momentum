import type { Session } from "next-auth";

import type { User } from "@prisma/client";

import { newDate } from "@/lib/date-utils";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

import { isSingleUserModeEnabled } from "./single-user-config";

const LOG_SOURCE = "SingleUserAuth";
const DEFAULT_SINGLE_USER_EMAIL = "single-user@localhost";
const SESSION_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

function configuredSingleUserEmail(): string | null {
  const email = process.env.MOMENTUM_SINGLE_USER_EMAIL?.trim();
  return email || null;
}

async function createLocalUser(email: string): Promise<User> {
  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name: "Local User",
      role: "admin",
    },
  });

  logger.info(
    "Resolved single-user mode local user",
    { userId: user.id },
    LOG_SOURCE
  );
  return user;
}

/**
 * Resolves the one user that owns a passwordless local installation.
 * A configured email is authoritative; otherwise an existing admin/user is
 * reused so enabling the mode on an existing install does not hide its data.
 */
export async function getSingleUser(): Promise<User | null> {
  if (!isSingleUserModeEnabled()) return null;

  const configuredEmail = configuredSingleUserEmail();
  if (configuredEmail) {
    const existingConfiguredUser = await prisma.user.findUnique({
      where: { email: configuredEmail },
    });
    if (existingConfiguredUser) return existingConfiguredUser;

    return createLocalUser(configuredEmail);
  }

  const existingAdmin = await prisma.user.findFirst({
    where: { role: "admin" },
    orderBy: { id: "asc" },
  });
  if (existingAdmin) return existingAdmin;

  const existingUser = await prisma.user.findFirst({
    orderBy: { id: "asc" },
  });
  if (existingUser) return existingUser;

  return createLocalUser(DEFAULT_SINGLE_USER_EMAIL);
}

/** Builds the client session shape used only in single-user mode. */
export async function getSingleUserSession(): Promise<Session | null> {
  const user = await getSingleUser();
  if (!user) return null;

  return {
    user: {
      id: user.id,
      name: user.name || "Local User",
      email: user.email || undefined,
      image: user.image || undefined,
      role: "admin",
    },
    expires: newDate(Date.now() + SESSION_MAX_AGE_MS).toISOString(),
    provider: "single-user",
    singleUser: true,
  };
}
