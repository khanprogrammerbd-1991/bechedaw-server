import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
import {
  verifyAuth,
  requireRole,
  requireApprovedSeller,
} from "../../middlewares/auth.middleware.js";

const router = Router();

// Approved Seller only: create a new listing (starts as pending)
router.post(
  "/",
  verifyAuth,
  requireRole("seller"),
  requireApprovedSeller,
  async (req, res, next) => {
    try {
      const {
        title,
        description,
        images,
        price,
        categoryId,
        condition,
        location,
      } = req.body;

      if (!title || typeof title !== "string" || !title.trim()) {
        return res
          .status(400)
          .json({ success: false, message: "Title is required." });
      }

      const parsedPrice = Number(price);
      if (Number.isNaN(parsedPrice) || parsedPrice <= 0) {
        return res
          .status(400)
          .json({ success: false, message: "Price must be a positive number." });
      }

      const allowedConditions = ["new", "like-new", "used", "refurbished"];
      if (!allowedConditions.includes(condition)) {
        return res.status(400).json({
          success: false,
          message: "Condition must be new, like-new, used, or refurbished.",
        });
      }

      if (!ObjectId.isValid(categoryId)) {
        return res
          .status(400)
          .json({ success: false, message: "Valid categoryId is required." });
      }

      const db = getDB();
      const categoryExists = await db
        .collection("categories")
        .findOne({ _id: new ObjectId(categoryId), isActive: true });

      if (!categoryExists) {
        return res
          .status(404)
          .json({ success: false, message: "Selected category not found." });
      }

      const safeImages = Array.isArray(images)
        ? images.filter((url) => typeof url === "string" && url.trim()).map((url) => url.trim())
        : [];

      const newListing = {
        title: title.trim(),
        description: typeof description === "string" ? description.trim() : "",
        images: safeImages,
        price: parsedPrice,
        categoryId: new ObjectId(categoryId),
        condition,
        location: typeof location === "string" ? location.trim() : "",
        sellerId: req.user.id,
        status: "pending",
        isFeatured: false,
        views: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const result = await db.collection("listings").insertOne(newListing);

      res.status(201).json({
        success: true,
        message: "Listing submitted and awaiting admin approval.",
        data: { _id: result.insertedId, ...newListing },
      });
    } catch (error) {
      next(error);
    }
  }
);

// Public: search, filter, sort, and paginate approved listings
router.get("/", async (req, res, next) => {
  try {
    const {
      search,
      categoryId,
      minPrice,
      maxPrice,
      condition,
      location,
      sortBy,
      featured,
      page = 1,
      limit = 12,
    } = req.query;

    const db = getDB();
    const filter = { status: "approved" }; // Only fetch approved listings

    // Text search for title and description
    if (search && typeof search === "string" && search.trim()) {
      filter.$text = { $search: search.trim() };
    }
// Filter by categoryId if provided and valid
    if (categoryId && ObjectId.isValid(categoryId)) {
      filter.categoryId = new ObjectId(categoryId);
    }
// Filter by price range if minPrice or maxPrice is provided
    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = {};
      const min = Number(minPrice);
      const max = Number(maxPrice);
      if (!Number.isNaN(min) && min >= 0) filter.price.$gte = min; // Ensure minPrice is a non-negative number
      if (!Number.isNaN(max) && max >= 0) filter.price.$lte = max;
      if (Object.keys(filter.price).length === 0) delete filter.price; // Remove price filter if both min and max are invalid
    }

    // Filter by condition if provided and valid
    const allowedConditions = ["new", "like-new", "used", "refurbished"]; // only allow 04 valid conditions
    if (condition && allowedConditions.includes(condition)) {
      filter.condition = condition;
    }

    if (location && typeof location === "string" && location.trim()) {
      filter.location = { $regex: location.trim(), $options: "i" };
    }

    if (featured === "true") {
      filter.isFeatured = true;
    }
// Determine sorting based on sortBy parameter
    let sortQuery = { createdAt: -1 }; // Default sorting: newest first
    if (sortBy === "price_asc") sortQuery = { price: 1 }; // Sort by price ascending
    if (sortBy === "price_desc") sortQuery = { price: -1 }; // Sort by price descending
    if (sortBy === "popular") sortQuery = { views: -1 }; // Sort by popularity (views)

    // Pagination logic
    const safePage = Math.max(1, parseInt(page, 10) || 1); // Ensure page is at least 1
    const safeLimit = Math.min(50, Math.max(1, parseInt(limit, 10) || 12)); // Ensure limit is between 1 and 50
    const skip = (safePage - 1) * safeLimit; // Calculate how many documents to skip based on the current page and limit

    // Fetch listings and total count in parallel for efficiency
    const [listings, totalCount] = await Promise.all([
      db
        .collection("listings")
        .find(filter)
        .sort(sortQuery)
        .skip(skip)
        .limit(safeLimit)
        .toArray(),
      db.collection("listings").countDocuments(filter),
    ]);
// Return the listings along with pagination info
    res.status(200).json({
      success: true,
      data: listings,
      pagination: {
        totalItems: totalCount,
        currentPage: safePage,
        totalPages: Math.ceil(totalCount / safeLimit),
        limit: safeLimit,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Public: get single approved listing details & increment views
router.get("/:id", async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid listing ID." });
    }

    const db = getDB();
    const listing = await db.collection("listings").findOneAndUpdate(
      { _id: new ObjectId(id), status: "approved" },
      { $inc: { views: 1 } },
      { returnDocument: "after" }
    );

    if (!listing) {
      return res
        .status(404)
        .json({ success: false, message: "Listing not found." });
    }

    res.status(200).json({
      success: true,
      data: listing,
    });
  } catch (error) {
    next(error);
  }
});

// Admin only: approve, reject, or feature/unfeature a listing
router.patch(
  "/:id/status",
  verifyAuth,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res
          .status(400)
          .json({ success: false, message: "Invalid listing ID." });
      }

      const { status, isFeatured } = req.body;
      const updateDoc = { updatedAt: new Date() };

      const allowedStatuses = ["pending", "approved", "rejected", "sold", "active"];
      if (status !== undefined) {
        if (!allowedStatuses.includes(status)) {
          return res.status(400).json({
            success: false,
            message: "Invalid status value.",
          });
        }
        updateDoc.status = status;
      }

      if (typeof isFeatured === "boolean") {
        updateDoc.isFeatured = isFeatured;
      }

      if (Object.keys(updateDoc).length === 1) {
        return res.status(400).json({
          success: false,
          message: "Provide status or isFeatured to update.",
        });
      }

      const db = getDB();
      const updatedListing = await db
        .collection("listings")
        .findOneAndUpdate(
          { _id: new ObjectId(id) },
          { $set: updateDoc },
          { returnDocument: "after" }
        );

      if (!updatedListing) {
        return res
          .status(404)
          .json({ success: false, message: "Listing not found." });
      }

      res.status(200).json({
        success: true,
        message: "Listing status updated successfully.",
        data: updatedListing,
      });
    } catch (error) {
      next(error);
    }
  }
);




export default router;
