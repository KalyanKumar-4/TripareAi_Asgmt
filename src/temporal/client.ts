import { randomUUID } from 'crypto';
import { Client, Connection } from '@temporalio/client';
import { config } from '../config/env';
import { HotelOffer } from '../types';
import { hotelOfferOrchestratorWorkflow } from './workflows';

export interface HotelOrchestrator {
  searchHotels(city: string): Promise<HotelOffer[]>;
  checkConnection(): Promise<boolean>;
  close(): Promise<void>;
}

export class TemporalHotelOrchestrator implements HotelOrchestrator {
  private connectionPromise: Promise<Connection> | null = null;
  private client: Client | null = null;

  private async getClient(): Promise<Client> {
    if (this.client) {
      return this.client;
    }

    if (!this.connectionPromise) {
      this.connectionPromise = Connection.connect({
        address: config.temporal.address,
      });
    }

    try {
      const connection = await this.connectionPromise;
      this.client = new Client({
        connection,
        namespace: config.temporal.namespace,
      });
      return this.client;
    } catch (err) {
      // Reset so subsequent requests can retry connecting after Temporal finishes booting
      this.connectionPromise = null;
      throw err;
    }
  }

  async searchHotels(city: string): Promise<HotelOffer[]> {
    const client = await this.getClient();
    const normalizedCity = city.trim().toLowerCase();

    return client.workflow.execute(hotelOfferOrchestratorWorkflow, {
      taskQueue: config.temporal.taskQueue,
      workflowId: `hotel-search-${normalizedCity}-${randomUUID()}`,
      args: [normalizedCity],
    });
  }

  async checkConnection(): Promise<boolean> {
    try {
      const client = await this.getClient();
      await client.workflowService.getSystemInfo({});
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    if (this.connectionPromise) {
      const conn = await this.connectionPromise.catch(() => null);
      await conn?.close();
    }
    this.connectionPromise = null;
    this.client = null;
  }
}

export const temporalOrchestrator = new TemporalHotelOrchestrator();
