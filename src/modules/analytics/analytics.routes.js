import { Router } from "express";
import { getDB } from "../../config/db.js";
import {
  verifyAuth,
  requireRole,
  requireApprovedSeller,
} from "../../middlewares/auth.middleware.js";

const router = Router();

// Admin only: platform-wide overview & trends using MongoDB Aggregation
router.get("/admin", verifyAuth, requireRole("admin"), async (req, res, next) => {
  try {
    const db = getDB();

    const [
      userCounts,
      listingStatusCounts,
      revenueStats,
      popularCategories,
      monthlyOrderTrends,
      pendingApplications,
    ] = await Promise.all([
      db.collection("user").aggregate([
        {
          $group: {
            _id: "$role",
            count: { $sum: 1 },
          },
        },
      ]).toArray(),

      db.collection("listings").aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]).toArray(),

      db.collection("orders").aggregate([
        { $match: { paymentStatus: "paid" } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            totalRevenue: { $sum: "$amount" },
          },
        },
        {
          $project: {
            _id: 0,
            totalOrders: 1,
            totalRevenue: 1,
          },
        },
      ]).toArray(),

      db.collection("listings").aggregate([
        { $match: { status: "approved" } },
        {
          $group: {
            _id: "$categoryId",
            listingCount: { $sum: 1 },
          },
        },
        { $sort: { listingCount: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: "categories",
            localField: "_id",
            foreignField: "_id",
            as: "category",
          },
        },
        {
          $project: {
            _id: 0,
            categoryId: "$_id",
            categoryName: { $arrayElemAt: ["$category.name", 0] },
            listingCount: 1,
          },
        },
      ]).toArray(),

      db.collection("orders").aggregate([
        { $match: { paymentStatus: "paid" } },
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            orders: { $sum: 1 },
            revenue: { $sum: "$amount" },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        {
          $project: {
            _id: 0,
            year: "$_id.year",
            month: "$_id.month",
            orders: 1,
            revenue: 1,
          },
        },
      ]).toArray(),

      db.collection("sellerApplications").countDocuments({ status: "pending" }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        userCounts,
        listingStatusCounts,
        revenue: revenueStats[0] || { totalOrders: 0, totalRevenue: 0 },
        popularCategories,
        monthlyOrderTrends,
        pendingSellerApplications: pendingApplications,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Approved Seller only: personal dashboard stats using MongoDB Aggregation
router.get(
  "/seller",
  verifyAuth,
  requireRole("seller"),
  requireApprovedSeller,
  async (req, res, next) => {
    try {
      const db = getDB();
      const sellerId = req.user.id;

      const [listingStats, salesStats, pendingShipments] = await Promise.all([
        db.collection("listings").aggregate([
          { $match: { sellerId } },
          {
            $group: {
              _id: "$status",
              count: { $sum: 1 },
            },
          },
        ]).toArray(),

        db.collection("orders").aggregate([
          { $match: { sellerId, paymentStatus: "paid" } },
          {
            $group: {
              _id: null,
              totalOrdersReceived: { $sum: 1 },
              totalSalesRevenue: { $sum: "$amount" },
            },
          },
          {
            $project: {
              _id: 0,
              totalOrdersReceived: 1,
              totalSalesRevenue: 1,
            },
          },
        ]).toArray(),

        db.collection("orders").countDocuments({
          sellerId,
          paymentStatus: "paid",
          status: "confirmed",
        }),
      ]);

      res.status(200).json({
        success: true,
        data: {
          listingStats,
          sales: salesStats[0] || {
            totalOrdersReceived: 0,
            totalSalesRevenue: 0,
          },
          pendingShipments,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
