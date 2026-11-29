import { ValidationError } from '../errors';
import {
  type Campaign,
  type CampaignContract,
  type CampaignIdInput,
  normalizeCampaignId,
} from './campaign';

export interface CampaignSnapshot {
  campaign: Campaign;
  availableUnusedFunds: bigint;
}

export interface AgentRewardSummary {
  campaignId: bigint;
  agent: string;
  claimableReward: bigint;
  totalEarned: bigint;
}

export async function getCampaignSnapshot(
  contract: CampaignContract,
  campaignId: CampaignIdInput,
): Promise<CampaignSnapshot> {
  const normalizedCampaignId =
    normalizeCampaignId(campaignId);

  const [campaign, availableUnusedFunds] =
    await Promise.all([
      contract.getCampaign(normalizedCampaignId),
      contract.availableUnusedFunds(
        normalizedCampaignId,
      ),
    ]);

  return {
    campaign,
    availableUnusedFunds,
  };
}

export async function getAgentRewardSummary(
  contract: CampaignContract,
  campaignId: CampaignIdInput,
  agent: string,
): Promise<AgentRewardSummary> {
  if (typeof agent !== 'string' || !agent.trim()) {
    throw new ValidationError(
      'agent must not be empty',
    );
  }

  const normalizedCampaignId =
    normalizeCampaignId(campaignId);

  const [claimableReward, totalEarned] =
    await Promise.all([
      contract.claimableReward(
        normalizedCampaignId,
        agent,
      ),
      contract.agentTotalEarned(
        normalizedCampaignId,
        agent,
      ),
    ]);

  return {
    campaignId: normalizedCampaignId,
    agent,
    claimableReward,
    totalEarned,
  };
}
