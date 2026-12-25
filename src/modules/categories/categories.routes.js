import { Router } from "express";
import { ObjectId } from "mongodb"; // Import ObjectId for validating and converting string IDs to MongoDB ObjectId
import { getDB } from "../../config/db.js";
import { verifyAuth, requireRole } from "../../middlewares/auth.middleware.js";

const router = Router();

// Public: get all active categories (or all if admin queries)
router.get("/", async (req, res, next) => {
  try {
    const db = getDB();
    const filter = req.query.all === "true" ? {} : { isActive: true };
    const categories = await db
      .collection("categories")
      .find(filter)
      .sort({ name: 1 })
      .toArray();

    res.status(200).json({ success: true, data: categories });
  } catch (error) {
    next(error);
  }
});

// Admin only: create a new category
router.post("/", verifyAuth, requireRole("admin"), async (req, res, next) => {
  try {
    const { name, description, image, isActive } = req.body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Category name is required.",
      });
    }

    const db = getDB();
    const newCategory = {
      name: name.trim(),
      description: typeof description === "string" ? description.trim() : "",
      image: typeof image === "string" ? image.trim() : "",
      isActive: typeof isActive === "boolean" ? isActive : true,
      createdAt: new Date(),
    };

    const result = await db.collection("categories").insertOne(newCategory);

    res.status(201).json({
      success: true,
      message: "Category created successfully.",
      data: { _id: result.insertedId, ...newCategory },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A category with this name already exists.",
      });
    }
    next(error);
  }
});

// Admin only: update category
router.patch("/:id", verifyAuth, requireRole("admin"), async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid category ID." });
    }

    const { name, description, image, isActive } = req.body;
    const updateDoc = {};

    if (typeof name === "string" && name.trim()) updateDoc.name = name.trim();
    if (typeof description === "string") updateDoc.description = description.trim();
    if (typeof image === "string") updateDoc.image = image.trim();
    if (typeof isActive === "boolean") updateDoc.isActive = isActive;

    if (Object.keys(updateDoc).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid fields provided for update.",
      });
    }

    const db = getDB();
    const result = await db
      .collection("categories")
      .findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: updateDoc },
        { returnDocument: "after" }
      );

    if (!result) {
      return res.status(404).json({ success: false, message: "Category not found." });
    }

    res.status(200).json({
      success: true,
      message: "Category updated successfully.",
      data: result,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A category with this name already exists.",
      });
    }
    next(error);
  }
});

// Admin only: delete category (blocked if listings use it)
router.delete("/:id", verifyAuth, requireRole("admin"), async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid category ID." });
    }

    const db = getDB();
    const linkedListing = await db
      .collection("listings")
      .findOne({ categoryId: new ObjectId(id) }, { projection: { _id: 1 } });

    if (linkedListing) {
      return res.status(409).json({
        success: false,
        message: "Cannot delete category because listings are attached to it.",
      });
    }

    const result = await db
      .collection("categories")
      .deleteOne({ _id: new ObjectId(id) });

    if (result.deletedCount === 0) {
      return res.status(404).json({ success: false, message: "Category not found." });
    }

    res.status(200).json({
      success: true,
      message: "Category deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
});

export default router;
