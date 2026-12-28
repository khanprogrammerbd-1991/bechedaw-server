import { Router } from "express";
import { getDB } from "../../config/db.js";
import { verifyAuth, requireRole } from "../../middlewares/auth.middleware.js";
import { ObjectId } from "mongodb";

const router = Router();

// Logged-in User (Buyer): submit a "Become a Seller" application
router.post("/", verifyAuth, requireRole("user"), async (req, res, next) => {
  try {
    const { businessName, businessDescription, nidOrDocument } = req.body;

    if (!businessName || typeof businessName !== "string" || !businessName.trim()) {
      return res.status(400).json({
        success: false,
        message: "Business name is required.",
      });
    }

    if (!nidOrDocument || typeof nidOrDocument !== "string" || !nidOrDocument.trim()) {
      return res.status(400).json({
        success: false,
        message: "NID or verification document URL is required.",
      });
    }

    const db = getDB();
    const existingPending = await db
      .collection("sellerApplications")
      .findOne({ userId: req.user.id, status: "pending" });

    if (existingPending) {
      return res.status(409).json({
        success: false,
        message: "You already have a pending seller application.",
      });
    }

    const application = {
      userId: req.user.id,
      businessName: businessName.trim(),
      businessDescription:
        typeof businessDescription === "string"
          ? businessDescription.trim()
          : "",
      nidOrDocument: nidOrDocument.trim(),
      status: "pending",
      reviewedBy: null,
      reviewedAt: null,
      createdAt: new Date(),
    };

    const result = await db
      .collection("sellerApplications")
      .insertOne(application);

    res.status(201).json({
      success: true,
      message: "Seller application submitted and awaiting admin review.",
      data: { _id: result.insertedId, ...application },
    });
  } catch (error) {
    next(error);
  }
});

// Logged-in User: check their own latest seller application
router.get("/me", verifyAuth, async (req, res, next) => {
  try {
    const db = getDB();
    const application = await db
      .collection("sellerApplications")
      .findOne({ userId: req.user.id }, { sort: { createdAt: -1 } });

    res.status(200).json({
      success: true,
      data: application || null,
    });
  } catch (error) {
    next(error);
  }
});

// Admin only: list seller applications (optionally filter by status)
router.get("/", verifyAuth, requireRole("admin"), async (req, res, next) => {
  try {
    const db = getDB();
    const { status } = req.query;
    const allowedStatuses = ["pending", "approved", "rejected"];
    const filter =
      status && allowedStatuses.includes(status) ? { status } : {};

    const applications = await db
      .collection("sellerApplications")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({
      success: true,
      data: applications,
    });
  } catch (error) {
    next(error);
  }
});

// Admin only: approve or reject a seller application
router.patch(
  "/:id/review",
  verifyAuth,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const { decision } = req.body;

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid application ID.",
        });
      }

      if (!["approved", "rejected"].includes(decision)) {
        return res.status(400).json({
          success: false,
          message: "Decision must be 'approved' or 'rejected'.",
        });
      }

      const db = getDB();
      const application = await db
        .collection("sellerApplications")
        .findOne({ _id: new ObjectId(id) });

      if (!application) {
        return res.status(404).json({
          success: false,
          message: "Seller application not found.",
        });
      }

      if (application.status !== "pending") {
        return res.status(409).json({
          success: false,
          message: `Application has already been ${application.status}.`,
        });
      }

      const reviewedAt = new Date();

      await db.collection("sellerApplications").updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            status: decision,
            reviewedBy: req.user.id,
            reviewedAt,
          },
        }
      );

      if (decision === "approved") {
        await db.collection("user").updateOne(
          { _id: new ObjectId(application.userId) },
          {
            $set: {
              role: "seller",
              sellerStatus: "approved",
              businessName: application.businessName,
              businessDescription: application.businessDescription,
              updatedAt: reviewedAt,
            },
          }
        );
      }

      res.status(200).json({
        success: true,
        message: `Seller application ${decision} successfully.`,
      });
    } catch (error) {
      next(error);
    }
  }
);

// Admin only: list users who registered directly with role="seller" and sellerStatus="pending"
router.get("/pending-users", verifyAuth, requireRole("admin"), async (req, res, next) => {
  try {
    const db = getDB();
    const sellers = await db
      .collection("user")
      .find(
        { role: "seller", sellerStatus: "pending" },
        { projection: { name: 1, email: 1, role: 1, sellerStatus: 1, createdAt: 1 } }
      )
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({
      success: true,
      data: sellers,
    });
  } catch (error) {
    next(error);
  }
});

// Admin only: approve or reject a pending seller user directly
router.patch(
  "/pending-users/:id/status",
  verifyAuth,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      if (!ObjectId.isValid(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid user ID.",
        });
      }

      if (!["approved", "rejected"].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Status must be 'approved' or 'rejected'.",
        });
      }

      const db = getDB();
      const result = await db.collection("user").updateOne(
        { _id: new ObjectId(id), role: "seller" },
        {
          $set: {
            sellerStatus: status,
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        return res.status(404).json({
          success: false,
          message: "Seller user not found.",
        });
      }

      res.status(200).json({
        success: true,
        message: `Seller ${status} successfully.`,
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
 