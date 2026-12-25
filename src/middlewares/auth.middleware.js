import { fromNodeHeaders } from "better-auth/node"; // Converts Express's raw req.headers into a standard Web Headers object that Better Auth understands.
import { getAuth } from "../config/auth.js";

// 1. Verify logged-in user (Session / JWT)
export const verifyAuth = async (req, res, next) => {
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session || !session.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Please log in first.",
      });
    }

    if (session.user.isBanned) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Your account has been banned.",
      });
    }

    req.user = session.user;
    req.session = session.session;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token.",
    });
  }
};

// 2. Role-Based Access Control (RBAC)
export const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Authentication required.",
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: You do not have permission for this action.",
      });
    }

    next();
  };
};

// 3. Approved Seller Guard (blocks pending/rejected sellers)
export const requireApprovedSeller = (req, res, next) => {
  if (req.user?.role !== "seller") {
    return res.status(403).json({
      success: false,
      message: "Forbidden: Seller account required.",
    });
  }

  if (req.user?.sellerStatus !== "approved") {
    return res.status(403).json({
      success: false,
      message: "Forbidden: Your seller account is awaiting admin approval.",
    });
  }

  next();
};
