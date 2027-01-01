import { Router } from "express";
import { requireAuth, type AuthenticatedRequest } from "../security/auth";
import {
  generatePeriodReport,
  getOverviewMetrics,
  summariesToCsv,
} from "../services/reports";

const router = Router();

router.get("/", requireAuth, async (req: AuthenticatedRequest, res) => {
  const period = req.query.period === "daily" ? "daily" : "weekly";
  const format = req.query.format === "csv" ? "csv" : "json";
  const includeOverview = req.query.overview === "true";

  const report = await generatePeriodReport(req.auth!.spaId, period);
  if (format === "csv") {
    const csv = summariesToCsv(report.summaries);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="spa-report-${period}.csv"`
    );
    res.send(csv);
    return;
  }

  const overview = includeOverview
    ? await getOverviewMetrics(req.auth!.spaId)
    : undefined;

  res.json({ ...report, ...(overview ? { overview } : {}) });
});

export default router;
