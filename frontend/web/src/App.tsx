import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface VaultData {
  id: string;
  name: string;
  encryptedValueHandle?: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue?: number;
}

interface UserHistory {
  action: string;
  vaultId: string;
  timestamp: number;
  status: string;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [vaults, setVaults] = useState<VaultData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingVault, setCreatingVault] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newVaultData, setNewVaultData] = useState({ name: "", encryptedValue: "", publicValue1: "", description: "" });
  const [selectedVault, setSelectedVault] = useState<VaultData | null>(null);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showConnectPrompt, setShowConnectPrompt] = useState(false);
  const [userHistory, setUserHistory] = useState<UserHistory[]>([]);
  const [stats, setStats] = useState({ totalVaults: 0, verifiedVaults: 0, avgPublicValue: 0, userVaults: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadData = async () => {
      try {
        await loadVaults();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
          await checkAvailability();
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [isConnected]);

  const loadVaults = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setVaults([]);
        return;
      }
      
      const businessIds = await contract.getAllBusinessIds();
      const vaultsList: VaultData[] = [];
      let totalPublic = 0;
      let userVaultCount = 0;
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          const vault: VaultData = {
            id: businessId,
            name: businessData.name,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          };
          
          vaultsList.push(vault);
          totalPublic += vault.publicValue1;
          if (address && vault.creator.toLowerCase() === address.toLowerCase()) {
            userVaultCount++;
          }
        } catch (e) {
          console.error('Error loading vault data:', e);
        }
      }
      
      setVaults(vaultsList);
      setStats({
        totalVaults: vaultsList.length,
        verifiedVaults: vaultsList.filter(v => v.isVerified).length,
        avgPublicValue: vaultsList.length > 0 ? Math.round(totalPublic / vaultsList.length) : 0,
        userVaults: userVaultCount
      });
      
      if (address) {
        updateUserHistory('view_list', 'all', 'success');
      }
    } catch (e) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setVaults([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (contract) {
        const available = await contract.isAvailable();
        if (available) {
          setTransactionStatus({ 
            visible: true, 
            status: "success", 
            message: "Contract is available" 
          });
          setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        }
      }
    } catch (error) {
      console.error('Availability check failed:', error);
    }
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create vaults" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM initializing" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setShowCreateModal(true);
  };

  const createVault = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setCreatingVault(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating vault with FHE encryption..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      
      const encryptedValue = parseInt(newVaultData.encryptedValue) || 0;
      const businessId = `vault-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, encryptedValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newVaultData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newVaultData.publicValue1) || 0,
        0,
        newVaultData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for confirmation..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Vault created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadVaults();
      updateUserHistory('create_vault', businessId, 'success');
      setShowCreateModal(false);
      setNewVaultData({ name: "", encryptedValue: "", publicValue1: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Submission failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      updateUserHistory('create_vault', 'failed', 'error');
    } finally { 
      setCreatingVault(false); 
    }
  };

  const handleDecryptClick = async (vaultId: string) => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    return await decryptVaultData(vaultId);
  };

  const decryptVaultData = async (vaultId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(vaultId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        updateUserHistory('decrypt_verify', vaultId, 'success');
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(vaultId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(vaultId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadVaults();
      
      setTransactionStatus({ visible: true, status: "success", message: "Decrypted and verified!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      updateUserHistory('decrypt_verify', vaultId, 'success');
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadVaults();
        updateUserHistory('decrypt_verify', vaultId, 'success');
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      updateUserHistory('decrypt_verify', vaultId, 'error');
      return null; 
    }
  };

  const updateUserHistory = (action: string, vaultId: string, status: string) => {
    const newHistory: UserHistory = {
      action,
      vaultId,
      timestamp: Date.now(),
      status
    };
    setUserHistory(prev => [newHistory, ...prev.slice(0, 9)]);
  };

  const renderStats = () => {
    return (
      <div className="stats-container">
        <div className="stat-card copper">
          <div className="stat-icon">📊</div>
          <div className="stat-content">
            <h3>Total Vaults</h3>
            <div className="stat-value">{stats.totalVaults}</div>
          </div>
        </div>
        <div className="stat-card gold">
          <div className="stat-icon">✅</div>
          <div className="stat-content">
            <h3>Verified</h3>
            <div className="stat-value">{stats.verifiedVaults}</div>
          </div>
        </div>
        <div className="stat-card silver">
          <div className="stat-icon">⭐</div>
          <div className="stat-content">
            <h3>Avg Score</h3>
            <div className="stat-value">{stats.avgPublicValue}/10</div>
          </div>
        </div>
        <div className="stat-card bronze">
          <div className="stat-icon">👤</div>
          <div className="stat-content">
            <h3>Your Vaults</h3>
            <div className="stat-value">{stats.userVaults}</div>
          </div>
        </div>
      </div>
    );
  };

  const renderUserHistory = () => {
    return (
      <div className="history-panel">
        <h3>User History</h3>
        <div className="history-list">
          {userHistory.length === 0 ? (
            <div className="empty-history">No recent activity</div>
          ) : (
            userHistory.map((history, index) => (
              <div key={index} className={`history-item ${history.status}`}>
                <div className="history-action">{history.action.replace('_', ' ')}</div>
                <div className="history-vault">{history.vaultId.substring(0, 8)}...</div>
                <div className="history-time">{new Date(history.timestamp).toLocaleTimeString()}</div>
                <div className={`history-status ${history.status}`}>{history.status}</div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading Vault Hub...</p>
    </div>
  );

  return (
    <div className="app-container">
      <div className="left-panel">
        <div className="logo-section">
          <div className="logo">VH</div>
          <h1>VaultHub Pro</h1>
          <p className="tagline">FHE Encrypted Content Platform</p>
        </div>
        
        <nav className="side-nav">
          <div className="nav-item active">
            <span className="nav-icon">🏠</span>
            Dashboard
          </div>
          <div className="nav-item">
            <span className="nav-icon">📦</span>
            My Vaults
          </div>
          <div className="nav-item">
            <span className="nav-icon">🔐</span>
            FHE Tools
          </div>
          <div className="nav-item">
            <span className="nav-icon">📈</span>
            Analytics
          </div>
          <div className="nav-item">
            <span className="nav-icon">⚙️</span>
            Settings
          </div>
        </nav>
        
        {renderUserHistory()}
        
        <div className="wallet-section">
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false} />
        </div>
      </div>
      
      <div className="right-panel">
        <div className="header-bar">
          <h2>Encrypted Content Vaults</h2>
          <div className="header-actions">
            <button 
              onClick={loadVaults} 
              className="refresh-btn metal-btn" 
              disabled={isRefreshing}
            >
              {isRefreshing ? "🌀" : "🔄"}
            </button>
            <button 
              onClick={handleCreateClick} 
              className={`create-btn metal-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
              title={!isConnected ? "Connect wallet" : !isInitialized ? "FHEVM initializing" : ""}
            >
              + New Vault
            </button>
          </div>
        </div>
        
        {renderStats()}
        
        <div className="content-grid">
          <div className="main-content">
            <div className="section-header">
              <h3>FHE Encrypted Vaults</h3>
              <div className="fhe-badge">🔐 FHE Secured</div>
            </div>
            
            <div className="vaults-grid">
              {vaults.length === 0 ? (
                <div className="no-vaults">
                  <div className="empty-icon">📭</div>
                  <p>No encrypted vaults found</p>
                  <button 
                    className={`create-btn metal-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                    onClick={handleCreateClick}
                  >
                    {!isConnected ? "Connect Wallet" : "Create First Vault"}
                  </button>
                </div>
              ) : (
                vaults.map((vault, index) => (
                  <div 
                    className={`vault-card ${vault.isVerified ? 'verified' : ''}`} 
                    key={index}
                    onClick={() => setSelectedVault(vault)}
                  >
                    <div className="vault-header">
                      <div className="vault-icon">🔐</div>
                      <div className="vault-status">
                        {vault.isVerified ? '✅ Verified' : '🔒 Encrypted'}
                      </div>
                    </div>
                    <div className="vault-title">{vault.name}</div>
                    <div className="vault-description">{vault.description}</div>
                    <div className="vault-meta">
                      <span>Score: {vault.publicValue1}/10</span>
                      <span>{new Date(vault.timestamp * 1000).toLocaleDateString()}</span>
                    </div>
                    <div className="vault-creator">By: {vault.creator.substring(0, 6)}...{vault.creator.substring(38)}</div>
                    {vault.isVerified && vault.decryptedValue && (
                      <div className="vault-decrypted">Value: {vault.decryptedValue}</div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
          
          <div className="side-content">
            <div className="info-panel">
              <h3>FHE Process</h3>
              <div className="process-steps">
                <div className="step">
                  <div className="step-number">1</div>
                  <div className="step-content">
                    <strong>Encrypt</strong>
                    <p>Integer data encrypted with FHE</p>
                  </div>
                </div>
                <div className="step">
                  <div className="step-number">2</div>
                  <div className="step-content">
                    <strong>Store</strong>
                    <p>Encrypted data stored on-chain</p>
                  </div>
                </div>
                <div className="step">
                  <div className="step-number">3</div>
                  <div className="step-content">
                    <strong>Decrypt</strong>
                    <p>Client performs offline decryption</p>
                  </div>
                </div>
                <div className="step">
                  <div className="step-number">4</div>
                  <div className="step-content">
                    <strong>Verify</strong>
                    <p>Proof submitted for validation</p>
                  </div>
                </div>
              </div>
            </div>
            
            <div className="chart-panel">
              <h3>Vault Statistics</h3>
              <div className="chart-container">
                <div className="chart-bar" style={{ height: `${Math.min(100, stats.verifiedVaults * 20)}%` }}>
                  <div className="bar-label">Verified</div>
                  <div className="bar-value">{stats.verifiedVaults}</div>
                </div>
                <div className="chart-bar" style={{ height: `${Math.min(100, (stats.totalVaults - stats.verifiedVaults) * 20)}%` }}>
                  <div className="bar-label">Encrypted</div>
                  <div className="bar-value">{stats.totalVaults - stats.verifiedVaults}</div>
                </div>
                <div className="chart-bar" style={{ height: `${Math.min(100, stats.userVaults * 20)}%` }}>
                  <div className="bar-label">Yours</div>
                  <div className="bar-value">{stats.userVaults}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreateVault 
          onSubmit={createVault} 
          onClose={() => setShowCreateModal(false)} 
          creating={creatingVault} 
          vaultData={newVaultData} 
          setVaultData={setNewVaultData}
          isEncrypting={isEncrypting}
        />
      )}
      
      {selectedVault && (
        <VaultDetailModal 
          vault={selectedVault} 
          onClose={() => { 
            setSelectedVault(null); 
          }} 
          isDecrypting={fheIsDecrypting} 
          decryptData={() => handleDecryptClick(selectedVault.id)}
          isConnected={isConnected}
          isFhevmInitialized={isInitialized && !fhevmInitializing}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

const ModalCreateVault: React.FC<{
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  vaultData: any;
  setVaultData: (data: any) => void;
  isEncrypting: boolean;
}> = ({ onSubmit, onClose, creating, vaultData, setVaultData, isEncrypting }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (name === 'encryptedValue' || name === 'publicValue1') {
      const intValue = value.replace(/[^\d]/g, '');
      setVaultData({ ...vaultData, [name]: intValue });
    } else {
      setVaultData({ ...vaultData, [name]: value });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal">
        <div className="modal-header">
          <h2>New Encrypted Vault</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <strong>FHE Encryption</strong>
            <p>Secret value will be encrypted with FHE (Integer only)</p>
          </div>
          
          <div className="form-group">
            <label>Vault Name *</label>
            <input 
              type="text" 
              name="name" 
              value={vaultData.name} 
              onChange={handleChange} 
              placeholder="Vault name..." 
            />
          </div>
          
          <div className="form-group">
            <label>Encrypted Value (Integer) *</label>
            <input 
              type="number" 
              name="encryptedValue" 
              value={vaultData.encryptedValue} 
              onChange={handleChange} 
              placeholder="Secret integer value..." 
              step="1"
              min="0"
            />
            <div className="data-type-label">FHE Encrypted</div>
          </div>
          
          <div className="form-group">
            <label>Public Score (1-10) *</label>
            <input 
              type="number" 
              min="1" 
              max="10" 
              name="publicValue1" 
              value={vaultData.publicValue1} 
              onChange={handleChange} 
              placeholder="Public score..." 
            />
            <div className="data-type-label">Public Data</div>
          </div>
          
          <div className="form-group">
            <label>Description</label>
            <textarea 
              name="description" 
              value={vaultData.description} 
              onChange={handleChange} 
              placeholder="Vault description..." 
              rows={3}
            />
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn metal-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || isEncrypting || !vaultData.name || !vaultData.encryptedValue || !vaultData.publicValue1} 
            className="submit-btn metal-btn"
          >
            {creating || isEncrypting ? "Encrypting..." : "Create Vault"}
          </button>
        </div>
      </div>
    </div>
  );
};

const VaultDetailModal: React.FC<{
  vault: VaultData;
  onClose: () => void;
  isDecrypting: boolean;
  decryptData: () => Promise<number | null>;
  isConnected: boolean;
  isFhevmInitialized: boolean;
}> = ({ vault, onClose, isDecrypting, decryptData, isConnected, isFhevmInitialized }) => {
  return (
    <div className="modal-overlay">
      <div className="detail-modal">
        <div className="modal-header">
          <h2>Vault Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="vault-info">
            <div className="info-row">
              <span>Name:</span>
              <strong>{vault.name}</strong>
            </div>
            <div className="info-row">
              <span>Creator:</span>
              <strong>{vault.creator.substring(0, 6)}...{vault.creator.substring(38)}</strong>
            </div>
            <div className="info-row">
              <span>Created:</span>
              <strong>{new Date(vault.timestamp * 1000).toLocaleDateString()}</strong>
            </div>
            <div className="info-row">
              <span>Public Score:</span>
              <strong>{vault.publicValue1}/10</strong>
            </div>
            <div className="info-row">
              <span>Description:</span>
              <div className="description-text">{vault.description}</div>
            </div>
          </div>
          
          <div className="data-section">
            <h3>Encrypted Data</h3>
            
            <div className="data-row">
              <div className="data-label">Encrypted Value:</div>
              <div className="data-value">
                {vault.isVerified && vault.decryptedValue ? 
                  `${vault.decryptedValue} (Verified)` : 
                  "🔒 FHE Encrypted"
                }
              </div>
              {!isConnected ? (
                <button 
                  className="decrypt-btn metal-btn disabled"
                  title="Connect wallet to decrypt"
                >
                  🔐 Connect
                </button>
              ) : !isFhevmInitialized ? (
                <button 
                  className="decrypt-btn metal-btn disabled"
                  title="FHEVM initializing"
                >
                  ⏳
                </button>
              ) : (
                <button 
                  className={`decrypt-btn metal-btn ${vault.isVerified ? 'verified' : ''}`}
                  onClick={decryptData} 
                  disabled={isDecrypting}
                >
                  {isDecrypting ? "🔓..." : vault.isVerified ? "✅ Verified" : "🔓 Decrypt"}
                </button>
              )}
            </div>
            
            <div className="fhe-info">
              <div className="fhe-icon">🔐</div>
              <div>
                <strong>FHE Encryption</strong>
                <p>Data is encrypted on-chain using FHE. Click decrypt for verification.</p>
              </div>
            </div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn metal-btn">Close</button>
        </div>
      </div>
    </div>
  );
};

export default App;