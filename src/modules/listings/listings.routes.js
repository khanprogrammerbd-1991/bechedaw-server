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
    const filter = { status: "approved" };

    if (search && typeof search === "string" && search.trim()) {
      filter.$text = { $search: search.trim() };
    }

    if (categoryId && ObjectId.isValid(categoryId)) {
      filter.categoryId = new ObjectId(categoryId);
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = {};
      const min = Number(minPrice);
      const max = Number(maxPrice);
      if (!Number.isNaN(min) && min >= 0) filter.price.$gte = min;
      if (!Number.isNaN(max) && max >= 0) filter.price.$lte = max;
      if (Object.keys(filter.price).length === 0) delete filter.price;
    }

    const allowedConditions = ["new", "like-new", "used", "refurbished"];
    if (condition && allowedConditions.includes(condition)) {
      filter.condition = condition;
    }

    if (location && typeof location === "string" && location.trim()) {
      filter.location = { $regex: location.trim(), $options: "i" };
    }

    if (featured === "true") {
      filter.isFeatured = true;
    }

    let sortQuery = { createdAt: -1 };
    if (sortBy === "price_asc") sortQuery = { price: 1 };
    if (sortBy === "price_desc") sortQuery = { price: -1 };
    if (sortBy === "popular") sortQuery = { views: -1 };

    const safePage = Math.max(1, parseInt(page, 10) || 1);
    const safeLimit = Math.min(50, Math.max(1, parseInt(limit, 10) || 12));
    const skip = (safePage - 1) * safeLimit;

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





export default router;
