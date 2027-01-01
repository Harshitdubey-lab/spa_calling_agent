import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { seedDatabase } from "../src/server/db/seed";

export { seedDatabase };

if (require.main === module) {
  const prisma = new PrismaClient();
  seedDatabase(prisma)
    .then(() => {
      console.log("Seed completed successfully.");
      return prisma.$disconnect();
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}
