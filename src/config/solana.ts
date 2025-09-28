import { Connection, Commitment, clusterApiUrl } from '@solana/web3.js';

/**
 * Solana network clusters
 */
export enum NetworkCluster {
  DEVNET = 'devnet',
  MAINNET = 'mainnet-beta',
  TESTNET = 'testnet'
}

/**
 * Solana configuration interface
 */
export interface SolanaConfig {
  network: NetworkCluster;
  rpcEndpoint: string;
  commitment: Commitment;
  recipientWallet: string;
}

/**
 * Default recipient wallet address (replace with your actual wallet)
 * This is a placeholder address - update with your actual wallet address
 */
export const DEFAULT_RECIPIENT_WALLET = 'YourWalletAddressHere123456789';

/**
 * RPC endpoints configuration
 */
export const RPC_ENDPOINTS = {
  [NetworkCluster.DEVNET]: process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC || clusterApiUrl('devnet'),
  [NetworkCluster.MAINNET]: process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC || clusterApiUrl('mainnet-beta'),
  [NetworkCluster.TESTNET]: process.env.NEXT_PUBLIC_SOLANA_TESTNET_RPC || clusterApiUrl('testnet')
} as const;

/**
 * Default commitment levels for different operations
 */
export const COMMITMENT_LEVELS = {
  PROCESSED: 'processed' as Commitment,
  CONFIRMED: 'confirmed' as Commitment,
  FINALIZED: 'finalized' as Commitment
} as const;

/**
 * Default Solana configuration
 */
const DEFAULT_CONFIG: SolanaConfig = {
  network: process.env.NODE_ENV === 'production' ? NetworkCluster.MAINNET : NetworkCluster.DEVNET,
  rpcEndpoint: process.env.NODE_ENV === 'production' 
    ? RPC_ENDPOINTS[NetworkCluster.MAINNET] 
    : RPC_ENDPOINTS[NetworkCluster.DEVNET],
  commitment: COMMITMENT_LEVELS.CONFIRMED,
  recipientWallet: process.env.NEXT_PUBLIC_RECIPIENT_WALLET || DEFAULT_RECIPIENT_WALLET
};

/**
 * Get Solana configuration based on environment or provided network
 */
export function getSolanaConfig(network?: NetworkCluster): SolanaConfig {
  const selectedNetwork = network || DEFAULT_CONFIG.network;
  
  return {
    network: selectedNetwork,
    rpcEndpoint: RPC_ENDPOINTS[selectedNetwork],
    commitment: COMMITMENT_LEVELS.CONFIRMED,
    recipientWallet: process.env.NEXT_PUBLIC_RECIPIENT_WALLET || DEFAULT_RECIPIENT_WALLET
  };
}

/**
 * Create and return a Solana connection instance
 */
export function getConnection(network?: NetworkCluster, commitment?: Commitment): Connection {
  const config = getSolanaConfig(network);
  const connectionCommitment = commitment || config.commitment;
  
  return new Connection(
    config.rpcEndpoint,
    {
      commitment: connectionCommitment,
      confirmTransactionInitialTimeout: 60000, // 60 seconds
      disableRetryOnRateLimit: false,
      wsEndpoint: undefined // Let the connection auto-detect WebSocket endpoint
    }
  );
}

/**
 * Get connection for specific operations with optimized commitment levels
 */
export const getConnectionForOperation = {
  /**
   * For reading data - faster but less reliable
   */
  read: () => getConnection(undefined, COMMITMENT_LEVELS.PROCESSED),
  
  /**
   * For sending transactions - balanced speed and reliability
   */
  send: () => getConnection(undefined, COMMITMENT_LEVELS.CONFIRMED),
  
  /**
   * For critical operations - slower but most reliable
   */
  critical: () => getConnection(undefined, COMMITMENT_LEVELS.FINALIZED)
};

/**
 * Network switching utility
 */
export function switchNetwork(newNetwork: NetworkCluster): SolanaConfig {
  return getSolanaConfig(newNetwork);
}

/**
 * Validate if a network cluster is supported
 */
export function isValidNetwork(network: string): network is NetworkCluster {
  return Object.values(NetworkCluster).includes(network as NetworkCluster);
}

/**
 * Get current network from environment
 */
export function getCurrentNetwork(): NetworkCluster {
  const envNetwork = process.env.NEXT_PUBLIC_SOLANA_NETWORK as NetworkCluster;
  
  if (envNetwork && isValidNetwork(envNetwork)) {
    return envNetwork;
  }
  
  return process.env.NODE_ENV === 'production' ? NetworkCluster.MAINNET : NetworkCluster.DEVNET;
}