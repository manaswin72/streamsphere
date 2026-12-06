import { NextFunction, Request, Response } from "express";
import { Role } from "@prisma/client";
import { AccessClaims, verifyAccessToken } from "./security";

declare global {
  namespace Express {
    interface Request {
      user?: AccessClaims;
      requestId?: string;
    }
  }
}

export function authenticate(req: Request, res: Response, next: NextFunction) {
  const value = req.header("authorization");
  if (!value?.startsWith("Bearer ")) {
    res.status(401).json({ error: { code: "UNAUTHENTICATED", message: "Sign in to continue." } });
    return;
  }
  try {
    req.user = verifyAccessToken(value.slice(7));
    next();
  } catch {
    res.status(401).json({ error: { code: "INVALID_TOKEN", message: "Your session is invalid or expired." } });
  }
}

export function allowRoles(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: { code: "FORBIDDEN", message: "You do not have permission to perform this action." } });
      return;
    }
    next();
  };
}

export function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    void handler(req, res, next).catch(next);
  };
}
