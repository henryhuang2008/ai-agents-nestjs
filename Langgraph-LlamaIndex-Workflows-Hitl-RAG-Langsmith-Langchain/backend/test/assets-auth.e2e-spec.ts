import { randomUUID } from "node:crypto";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { Role } from "@prisma/client";
import { createPrismaClient } from "@copilot/shared";
import { hash } from "bcryptjs";
import request from "supertest";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const databaseSuite = testDatabaseUrl ? describe : describe.skip;

databaseSuite("authentication and asset APIs", () => {
  const suffix = randomUUID();
  const analystEmail = `analyst-${suffix}@example.local`;
  const reviewerEmail = `reviewer-${suffix}@example.local`;
  const adminEmail = `admin-${suffix}@example.local`;
  const assetName = `api-${suffix}`;
  const password = "fixture-password";
  const prisma = createPrismaClient(testDatabaseUrl!);
  let app: INestApplication;

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl!;
    process.env.JWT_SECRET = "stage-two-test-secret-with-more-than-32-characters";
    const { AppModule } = await import("../src/app.module");
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication(new NodeAdapter());
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }));
    await app.init();
    const passwordHash = await hash(password, 4);
    await prisma.user.createMany({
      data: [
        { email: analystEmail, role: Role.ANALYST, passwordHash },
        { email: reviewerEmail, role: Role.REVIEWER, passwordHash },
        { email: adminEmail, role: Role.ADMIN, passwordHash },
      ],
    });
  }, 30_000);

  afterAll(async () => {
    await prisma.asset.deleteMany({ where: { name: assetName } });
    await prisma.user.deleteMany({
      where: { email: { in: [analystEmail, reviewerEmail, adminEmail] } },
    });
    await app?.close();
    await prisma.$disconnect();
  }, 30_000);

  async function token(email: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email, password })
      .expect(200);
    return response.body.accessToken as string;
  }

  it("requires a valid password and JWT", async () => {
    await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email: analystEmail, password: "incorrect" })
      .expect(401);
    await request(app.getHttpServer()).get("/assets").expect(401);
    await request(app.getHttpServer())
      .get("/assets")
      .set("Authorization", "Bearer invalid")
      .expect(401);
  });

  it("permits analysts to read and restricts imports to admins", async () => {
    const analystToken = await token(analystEmail);
    await request(app.getHttpServer())
      .get("/assets")
      .set("Authorization", `Bearer ${analystToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .post("/assets/import")
      .set("Authorization", `Bearer ${analystToken}`)
      .send({ assets: [] })
      .expect(403);
    const reviewerToken = await token(reviewerEmail);
    await request(app.getHttpServer())
      .post("/assets/import")
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({ assets: [] })
      .expect(403);
  });

  it("validates and imports an asset with an unknown software version", async () => {
    const adminToken = await token(adminEmail);
    const authorized = request(app.getHttpServer())
      .post("/assets/import")
      .set("Authorization", `Bearer ${adminToken}`);
    await authorized.send({ assets: [{ name: assetName }] }).expect(400);

    await request(app.getHttpServer())
      .post("/assets/import")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        assets: [{
          name: assetName,
          environment: "PRODUCTION",
          criticality: "HIGH",
          software: [{ name: "log4j-core", ecosystem: "maven" }],
        }],
      })
      .expect(201);
    const response = await request(app.getHttpServer())
      .get("/assets")
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(response.body).toEqual(expect.arrayContaining([
      expect.objectContaining({
        name: assetName,
        software: [expect.objectContaining({ name: "log4j-core", version: null })],
      }),
    ]));
  });
});
