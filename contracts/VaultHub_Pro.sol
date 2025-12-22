pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract VaultHubPro is ZamaEthereumConfig {
    
    struct SubscriptionData {
        string name;                    
        euint32 encryptedValue;        
        uint256 publicValue1;          
        uint256 publicValue2;          
        string description;            
        address creator;               
        uint256 timestamp;             
        uint32 decryptedValue; 
        bool isVerified; 
    }
    

    mapping(string => SubscriptionData) public subscriptionData;
    
    string[] public subscriptionIds;
    
    event SubscriptionDataCreated(string indexed subscriptionId, address indexed creator);
    event DecryptionVerified(string indexed subscriptionId, uint32 decryptedValue);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createSubscriptionData(
        string calldata subscriptionId,
        string calldata name,
        externalEuint32 encryptedValue,
        bytes calldata inputProof,
        uint256 publicValue1,
        uint256 publicValue2,
        string calldata description
    ) external {
        require(bytes(subscriptionData[subscriptionId].name).length == 0, "Subscription data already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedValue, inputProof)), "Invalid encrypted input");
        
        subscriptionData[subscriptionId] = SubscriptionData({
            name: name,
            encryptedValue: FHE.fromExternal(encryptedValue, inputProof),
            publicValue1: publicValue1,
            publicValue2: publicValue2,
            description: description,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedValue: 0,
            isVerified: false
        });
        
        FHE.allowThis(subscriptionData[subscriptionId].encryptedValue);
        
        FHE.makePubliclyDecryptable(subscriptionData[subscriptionId].encryptedValue);
        
        subscriptionIds.push(subscriptionId);
        
        emit SubscriptionDataCreated(subscriptionId, msg.sender);
    }
    
    function verifyDecryption(
        string calldata subscriptionId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(subscriptionData[subscriptionId].name).length > 0, "Subscription data does not exist");
        require(!subscriptionData[subscriptionId].isVerified, "Data already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(subscriptionData[subscriptionId].encryptedValue);
        
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        subscriptionData[subscriptionId].decryptedValue = decodedValue;
        subscriptionData[subscriptionId].isVerified = true;
        
        emit DecryptionVerified(subscriptionId, decodedValue);
    }
    
    function getEncryptedValue(string calldata subscriptionId) external view returns (euint32) {
        require(bytes(subscriptionData[subscriptionId].name).length > 0, "Subscription data does not exist");
        return subscriptionData[subscriptionId].encryptedValue;
    }
    
    function getSubscriptionData(string calldata subscriptionId) external view returns (
        string memory name,
        uint256 publicValue1,
        uint256 publicValue2,
        string memory description,
        address creator,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedValue
    ) {
        require(bytes(subscriptionData[subscriptionId].name).length > 0, "Subscription data does not exist");
        SubscriptionData storage data = subscriptionData[subscriptionId];
        
        return (
            data.name,
            data.publicValue1,
            data.publicValue2,
            data.description,
            data.creator,
            data.timestamp,
            data.isVerified,
            data.decryptedValue
        );
    }
    
    function getAllSubscriptionIds() external view returns (string[] memory) {
        return subscriptionIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}