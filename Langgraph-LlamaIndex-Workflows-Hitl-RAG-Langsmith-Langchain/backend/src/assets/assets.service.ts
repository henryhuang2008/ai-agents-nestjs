import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../database/prisma.service";
import { AssetInputDto } from "./dto/import-assets.dto";

const assetSelection = {
  id: true,
  name: true,
  environment: true,
  criticality: true,
  owner: true,
  software: {
    select: { name: true, version: true, ecosystem: true },
    orderBy: { name: "asc" },
  },
} satisfies Prisma.AssetSelect;

@Injectable()
export class AssetsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.asset.findMany({
      select: assetSelection,
      orderBy: { name: "asc" },
    });
  }

  async import(assets: AssetInputDto[]): Promise<{ count: number }> {
    if (new Set(assets.map((asset) => asset.name)).size !== assets.length) {
      throw new BadRequestException("Asset names must be unique within an import");
    }
    await this.prisma.$transaction(async (transaction) => {
      for (const asset of assets) {
        const software = asset.software.map((item) => ({
          name: item.name,
          version: item.version,
          ecosystem: item.ecosystem,
        }));
        await transaction.asset.upsert({
          where: { name: asset.name },
          create: {
            name: asset.name,
            environment: asset.environment,
            criticality: asset.criticality,
            owner: asset.owner,
            software: { create: software },
          },
          update: {
            environment: asset.environment,
            criticality: asset.criticality,
            owner: asset.owner,
            software: {
              deleteMany: {},
              create: software,
            },
          },
        });
      }
    });
    return { count: assets.length };
  }
}
