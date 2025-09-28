'use client';

import React, { FC, ReactNode, useMemo, useCallback } from 'react';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui';
import { PhantomWalletAdapter } from '@solana/wallet-adapter-phantom';
import { SolflareWalletAdapter } from '@solana/wallet-adapter-solflare';
import { CoinbaseWalletAdapter } from '@solana/wallet-adapter-coinbase';
import { WalletAdapterNetwork, WalletError } from '@solana/wallet-adapter-base';
import { clusterApiUrl } from '@solana/web3.js';
import { getSolanaConfig, NetworkCluster } from '@/config/solana';

// Import wallet adapter CSS
require('@solana/wallet-adapter-react-ui/styles.css');

interface WalletContextProviderProps {
  children: ReactNode;
}

interface WalletErrorBoundaryState {
  hasError: boolean;
  error?: Error;
}

class WalletErrorBoundary extends React.Component<
  { children: ReactNode; onError?: (error: Error) => void },
  WalletErrorBoundaryState
> {
  constructor(props: { children: ReactNode; onError?: (error: Error) => void }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): WalletErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Wallet Error Boundary caught an error:', error, errorInfo);
    this.props.onError?.(error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[200px] p-6 bg-red-50 border border-red-200 rounded-lg">
          <div className="text-red-600 text-xl font-semibold mb-2">
            Wallet Connection Error
          </div>
          <div className="text-red-500 text-sm text-center mb-4">
            {this.state.error?.message || 'An unexpected error occurred with the wallet connection.'}
          </div>
          <button
            onClick={() => this.setState({ hasError: false, error: undefined })}
            className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors"
          >
            Try Again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export const WalletContextProvider: FC<WalletContextProviderProps> = ({ children }) => {
  // Get Solana configuration
  const solanaConfig = getSolanaConfig();
  
  // The network can be set to 'devnet', 'testnet', or 'mainnet-beta'
  const network = useMemo(() => {
    switch (solanaConfig.network) {
      case NetworkCluster.MAINNET:
        return WalletAdapterNetwork.Mainnet;
      case NetworkCluster.TESTNET:
        return WalletAdapterNetwork.Testnet;
      case NetworkCluster.DEVNET:
      default:
        return WalletAdapterNetwork.Devnet;
    }
  }, [solanaConfig.network]);

  // You can also provide a custom RPC endpoint
  const endpoint = useMemo(() => {
    // Use custom RPC endpoint if provided, otherwise use default cluster URL
    return solanaConfig.rpcEndpoint || clusterApiUrl(network);
  }, [network, solanaConfig.rpcEndpoint]);

  // Initialize wallet adapters
  const wallets = useMemo(
    () => [
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter(),
      new CoinbaseWalletAdapter(),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [network]
  );

  // Handle wallet errors
  const onError = useCallback((error: WalletError) => {
    console.error('Wallet error:', error);
    
    // You can customize error handling based on error type
    switch (error.name) {
      case 'WalletConnectionError':
        console.error('Failed to connect to wallet:', error.message);
        break;
      case 'WalletDisconnectedError':
        console.error('Wallet disconnected:', error.message);
        break;
      case 'WalletTimeoutError':
        console.error('Wallet connection timeout:', error.message);
        break;
      case 'WalletNotFoundError':
        console.error('Wallet not found:', error.message);
        break;
      default:
        console.error('Unknown wallet error:', error.message);
    }
    
    // You can also show toast notifications here
    // toast.error(`Wallet Error: ${error.message}`);
  }, []);

  // Handle wallet error boundary errors
  const handleErrorBoundary = useCallback((error: Error) => {
    console.error('Wallet Error Boundary:', error);
    // You can send error reports to your analytics service here
  }, []);

  return (
    <WalletErrorBoundary onError={handleErrorBoundary}>
      <ConnectionProvider 
        endpoint={endpoint}
        config={{
          commitment: solanaConfig.commitment,
          confirmTransactionInitialTimeout: 60000,
          disableRetryOnRateLimit: false,
        }}
      >
        <WalletProvider 
          wallets={wallets} 
          onError={onError}
          autoConnect={true} // Enable auto-connect on page load
        >
          <WalletModalProvider>
            {children}
          </WalletModalProvider>
        </WalletProvider>
      </ConnectionProvider>
    </WalletErrorBoundary>
  );
};

// Export individual components for flexibility
export { WalletErrorBoundary };

// Custom hook for wallet connection with error handling
export const useWalletWithErrorHandling = () => {
  const { wallet, connect, disconnect, connecting, connected, publicKey } = 
    require('@solana/wallet-adapter-react').useWallet();

  const connectWithErrorHandling = useCallback(async () => {
    if (!wallet) {
      throw new Error('No wallet selected');
    }

    try {
      await connect();
    } catch (error: any) {
      console.error('Failed to connect wallet:', error);
      
      // Handle specific error cases
      if (error.name === 'WalletNotFoundError') {
        throw new Error(`${wallet.adapter.name} wallet not found. Please install the wallet extension.`);
      } else if (error.name === 'WalletConnectionError') {
        throw new Error('Failed to connect to wallet. Please try again.');
      } else {
        throw new Error(`Wallet connection failed: ${error.message}`);
      }
    }
  }, [wallet, connect]);

  const disconnectWithErrorHandling = useCallback(async () => {
    try {
      await disconnect();
    } catch (error: any) {
      console.error('Failed to disconnect wallet:', error);
      // Don't throw here as disconnect should be silent
    }
  }, [disconnect]);

  return {
    wallet,
    connect: connectWithErrorHandling,
    disconnect: disconnectWithErrorHandling,
    connecting,
    connected,
    publicKey,
  };
};

// Type exports for convenience
export type { WalletContextProviderProps };