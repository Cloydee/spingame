
import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactDOM from 'react-dom/client';

// --- CONFIGURATION ---
const JSONBLOB_CONFIG = {
    // IMPORTANT: Create a new blob on jsonblob.com and paste the ID here.
    // The blob must be publicly readable and writable.
    blobId: '1403945418873823232'
};
const API_URL_BASE = 'https://jsonblob.com/api/jsonBlob/';
const POLLING_INTERVAL = 2000; // 2 seconds

// --- GAME CONSTANTS ---
const SYMBOLS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const GRID_SIZE = 3;
const INITIAL_BALANCE = 0;
const MAX_PLAYERS = 5;
const JACKPOT_CONTRIBUTION_RATE = 0.01; // 1% of each bet goes to the jackpot
const BIG_WIN_MULTIPLIER = 10;
const MEGA_WIN_MULTIPLIER = 25;
const INITIAL_JACKPOT = 500;

// --- DATA STRUCTURES ---
interface ChatMessage {
    sender: 'player' | 'agent';
    text: string;
    timestamp: number;
}

interface PlayerData {
    id: string;
    balance: number;
    totalWinnings: number;
    winningsTimestamp: number | null;
    pendingWithdrawalAmount: number;
    isActive: boolean;
    passcode: string | null;
    winProbability: number;
    messages: ChatMessage[];
    hasUnreadAgentMessages: boolean;
    hasUnreadPlayerMessages: boolean;
}

interface PlayersState {
    [playerId: string]: PlayerData;
}

interface PendingRequest {
    playerId: string;
    ref: string;
}

interface PasscodeResetRequest {
    playerId: string;
    mobileNumber: string;
}

interface WithdrawalRequest {
    playerId: string;
    amount: number;
    gcashNumber: string;
    timestamp: string;
    status: 'pending' | 'paid' | 'rejected';
}

interface GameState {
    players: PlayersState;
    progressiveJackpot: number;
    pendingFundRequests: PendingRequest[];
    withdrawalRequests: WithdrawalRequest[];
    passcodeResetRequests: PasscodeResetRequest[];
}

// --- INITIAL STATE ---
const getInitialGameState = (): GameState => {
    const players: PlayersState = {};
    for (let i = 1; i <= MAX_PLAYERS; i++) {
        const playerId = `Player ${i}`;
        players[playerId] = {
            id: playerId,
            balance: INITIAL_BALANCE,
            totalWinnings: 0,
            winningsTimestamp: null,
            pendingWithdrawalAmount: 0,
            isActive: false,
            passcode: null,
            winProbability: 0.1, // Default 10% win chance
            messages: [],
            hasUnreadAgentMessages: false,
            hasUnreadPlayerMessages: false,
        };
    }
    return {
        players,
        progressiveJackpot: INITIAL_JACKPOT,
        pendingFundRequests: [],
        withdrawalRequests: [],
        passcodeResetRequests: [],
    };
};

// Helper to generate a random grid
const generateRandomGrid = () => {
    return Array.from({ length: GRID_SIZE }, () =>
        Array.from({ length: GRID_SIZE }, () => SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)])
    );
};


const Game = () => {
    // --- STATE MANAGEMENT ---
    const [gameState, setGameState] = useState<GameState | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isUpdating, setIsUpdating] = useState(false);
    const [isInitializing, setIsInitializing] = useState(true);
    const [currentPlayerId, setCurrentPlayerId] = useState<string | null>(null);
    const etagRef = useRef<string | null>(null);

    // Game UI State (Client-side only)
    const [grid, setGrid] = useState<string[][]>([['?', '?', '?'], ['?', '?', '?'], ['?', '?', '?']]);
    const [currentBet, setCurrentBet] = useState<number | null>(null);
    const [spinning, setSpinning] = useState(false);
    const [message, setMessage] = useState('');
    const [lastWin, setLastWin] = useState(0);
    const [winningCells, setWinningCells] = useState<[number, number][]>([]);
    const [shakeBalance, setShakeBalance] = useState(false);

    // Modal State
    const [isAddFundsModalOpen, setIsAddFundsModalOpen] = useState(false);
    const [copyButtonText, setCopyButtonText] = useState('Copy');
    const [transactionRef, setTransactionRef] = useState('');
    const [isVerifying, setIsVerifying] = useState(false);
    const [verificationMessage, setVerificationMessage] = useState('');
    const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
    const [isWinningsModalOpen, setIsWinningsModalOpen] = useState(false);
    const [winningsModalStep, setWinningsModalStep] = useState<'options' | 'select_amount' | 'withdraw'>('options');
    const [withdrawalAmount, setWithdrawalAmount] = useState<number | null>(null);
    const [isWithdrawalHistoryModalOpen, setIsWithdrawalHistoryModalOpen] = useState(false);
    const [gcashNumberInput, setGcashNumberInput] = useState('');
    const [gcashNumberError, setGcashNumberError] = useState('');
    const [isForfeitureWarningModalOpen, setIsForfeitureWarningModalOpen] = useState(false);
    const [withdrawalArgs, setWithdrawalArgs] = useState<{ amount: number } | null>(null);


    // Agent State
    const [isAgentLoginModalOpen, setIsAgentLoginModalOpen] = useState(false);
    const [isAgentPanelOpen, setIsAgentPanelOpen] = useState(false);
    const [agentPasswordInput, setAgentPasswordInput] = useState('');
    const [agentLoginError, setAgentLoginError] = useState('');
    const [creditAmounts, setCreditAmounts] = useState<{ [key: string]: string }>({});
    const [directCreditAmounts, setDirectCreditAmounts] = useState<{ [playerId: string]: string }>({});
    const [newlyResetPasscode, setNewlyResetPasscode] = useState<{playerId: string; passcode: string} | null>(null);
    const [playerToReset, setPlayerToReset] = useState<string | null>(null);
    const [playerToForfeit, setPlayerToForfeit] = useState<string | null>(null);
    const [timers, setTimers] = useState<{ [playerId: string]: string }>({});


    // Passcode State
    const [isPasscodeModalOpen, setIsPasscodeModalOpen] = useState(false);
    const [isNewPasscodeModalOpen, setIsNewPasscodeModalOpen] = useState(false);
    const [passcodeInput, setPasscodeInput] = useState('');
    const [passcodeError, setPasscodeError] = useState('');
    const [selectedPlayerForLogin, setSelectedPlayerForLogin] = useState<string | null>(null);
    const [generatedPasscode, setGeneratedPasscode] = useState<string | null>(null);
    const [lobbyMessage, setLobbyMessage] = useState('');
    const [isForgotPasswordMode, setIsForgotPasswordMode] = useState(false);
    const [mobileNumberInput, setMobileNumberInput] = useState('');
    const [mobileNumberError, setMobileNumberError] = useState('');

    // New Feature State
    const [winCelebration, setWinCelebration] = useState<'big' | 'mega' | 'jackpot' | null>(null);
    const [isGambleModalOpen, setIsGambleModalOpen] = useState(false);
    const [gambleAmount, setGambleAmount] = useState(0);

    // Chat State
    const [isChatModalOpen, setIsChatModalOpen] = useState(false);
    const [playerChatInput, setPlayerChatInput] = useState('');
    const [agentChatInputs, setAgentChatInputs] = useState<{[playerId: string]: string}>({});
    const [activeAgentChatId, setActiveAgentChatId] = useState<string | null>(null);
    const playerChatBodyRef = useRef<HTMLDivElement>(null);
    const agentChatBodyRef = useRef<HTMLDivElement>(null);

    // --- API & STATE SYNC LOGIC ---
    const updateGameState = useCallback(async (updater: (draft: GameState) => GameState | void, optimisticUpdate = true) => {
        if (!JSONBLOB_CONFIG.blobId) return;
        setIsUpdating(true);

        let retries = 5;
        while (retries > 0) {
            try {
                // 1. Fetch current state and ETag
                const getResponse = await fetch(`${API_URL_BASE}${JSONBLOB_CONFIG.blobId}`);
                if (!getResponse.ok && getResponse.status !== 404) throw new Error(`Failed to fetch game state (${getResponse.status})`);
                
                const currentEtag = getResponse.headers.get('ETag'); // This is null on a 404
                const stateText = await getResponse.text();
                let currentState;
                if (getResponse.status === 404 || !stateText) {
                    currentState = getInitialGameState();
                } else {
                    try {
                        const parsedState = JSON.parse(stateText);
                        // If parsed state is null, or doesn't have the 'players' key, re-initialize
                        if (!parsedState || !parsedState.players) {
                            currentState = getInitialGameState();
                        } else {
                            currentState = parsedState;
                        }
                    } catch (e) {
                        // If JSON.parse throws, it's invalid, so re-initialize
                        console.error("Error parsing current state, re-initializing.", e);
                        currentState = getInitialGameState();
                    }
                }

                // 2. Apply updates to a draft
                const draftState = JSON.parse(JSON.stringify(currentState));
                const result = updater(draftState);
                const nextState = result === undefined ? draftState : result;

                if (optimisticUpdate) {
                    setGameState(nextState);
                }

                // 3. Try to write back, using ETag for concurrency control if it exists
                const headers: HeadersInit = { 
                    'Content-Type': 'application/json', 
                    'Accept': 'application/json' 
                };
                if (currentEtag) {
                    headers['If-Match'] = currentEtag;
                }

                const putResponse = await fetch(`${API_URL_BASE}${JSONBLOB_CONFIG.blobId}`, {
                    method: 'PUT',
                    headers: headers,
                    body: JSON.stringify(nextState),
                });

                if (putResponse.ok) {
                    const newEtag = putResponse.headers.get('ETag');
                    etagRef.current = newEtag;
                    if (!optimisticUpdate) setGameState(nextState);
                    setIsUpdating(false);
                    return; // Success
                }

                if (putResponse.status === 412) { // Precondition Failed (Conflict)
                    retries--;
                    console.warn(`Conflict detected, retrying... (${retries} retries left)`);
                    await new Promise(res => setTimeout(res, 250 + Math.random() * 500));
                    continue;
                }
                
                throw new Error(`Failed to update game state: ${putResponse.statusText} (${putResponse.status})`);

            } catch (err: any) {
                console.error("Error in updateGameState:", err);
                setError(err.message);
                setIsUpdating(false);
                return;
            }
        }
        setError("Could not save changes. The game is busy. Please try again.");
        setIsUpdating(false);

    }, []);
    
    // This combined effect handles initial load and subsequent polling.
    useEffect(() => {
        if (!JSONBLOB_CONFIG.blobId) {
            setError("JSONBlob ID is not configured.");
            setIsInitializing(false);
            return;
        }

        let isMounted = true;

        const syncState = async (isInitialLoad = false) => {
            if (isInitialLoad) {
                setIsInitializing(true);
            }

            try {
                const response = await fetch(`${API_URL_BASE}${JSONBLOB_CONFIG.blobId}`);
                if (!isMounted) return;

                const newEtag = response.headers.get('ETag');

                // For polling calls, if ETag hasn't changed, we can stop early.
                if (!isInitialLoad && etagRef.current && newEtag === etagRef.current) {
                    return;
                }

                if (response.ok) {
                    const data = await response.json().catch(() => null); // Graceful JSON parse
                    if (data && data.players) {
                        setGameState(data);
                        etagRef.current = newEtag;
                    } else if (isInitialLoad) {
                        // Data is malformed on first load, so re-initialize.
                        console.warn("Remote state is malformed. Re-initializing.");
                        await updateGameState(() => getInitialGameState(), false);
                    }
                } else if (response.status === 404) {
                    // Blob not found. Only create it on the initial load.
                    if (isInitialLoad) {
                        console.log("No remote state found. Creating initial state.");
                        await updateGameState(() => getInitialGameState(), false);
                    } else {
                        // If it disappears mid-session, that's a critical error.
                        setError("Game session lost. Please refresh the page.");
                    }
                } else {
                    // Handle other server errors
                    throw new Error(`Server error: ${response.statusText} (${response.status})`);
                }
            } catch (err: any) {
                if (isMounted) {
                    console.error("Failed to sync game state:", err);
                    setError(err.message);
                }
            } finally {
                if (isMounted && isInitialLoad) {
                    setIsInitializing(false);
                }
            }
        };

        syncState(true); // Initial load
        const interval = setInterval(() => syncState(false), POLLING_INTERVAL);

        return () => {
            isMounted = false;
            clearInterval(interval);
        };
    }, [updateGameState]);


    // Derived State for the current player
    const playersState = gameState?.players;
    const progressiveJackpot = gameState?.progressiveJackpot ?? INITIAL_JACKPOT;
    const pendingRequests = gameState?.pendingFundRequests ?? [];
    const withdrawalRequests = gameState?.withdrawalRequests ?? [];
    const passcodeResetRequests = gameState?.passcodeResetRequests ?? [];
    
    const currentPlayer = (currentPlayerId && playersState) ? playersState[currentPlayerId] : null;
    const balance = currentPlayer?.balance ?? 0;
    const totalWinnings = currentPlayer?.totalWinnings ?? 0;
    const pendingWithdrawalAmount = currentPlayer?.pendingWithdrawalAmount ?? 0;
    const activeAgentChat = (activeAgentChatId && playersState) ? playersState[activeAgentChatId] : null;

    useEffect(() => {
        if (currentPlayerId) {
            setMessage('Add funds or place a bet to start!');
        }
    }, [currentPlayerId]);
    
     useEffect(() => {
        if (!isAgentPanelOpen || !playersState) return;

        const interval = setInterval(() => {
            const newTimers: { [playerId: string]: string } = {};
            Object.values(playersState).forEach(player => {
                if (player.totalWinnings > 0 && player.winningsTimestamp) {
                    const endTime = player.winningsTimestamp + 24 * 60 * 60 * 1000;
                    const now = Date.now();
                    const timeLeft = endTime - now;

                    if (timeLeft <= 0) {
                        newTimers[player.id] = 'Ready to Forfeit';
                    } else {
                        const hours = Math.floor(timeLeft / (1000 * 60 * 60));
                        const minutes = Math.floor((timeLeft / 1000 / 60) % 60);
                        const seconds = Math.floor((timeLeft / 1000) % 60);
                        newTimers[player.id] = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
                    }
                } else {
                    newTimers[player.id] = 'N/A';
                }
            });
            setTimers(newTimers);
        }, 1000);

        return () => clearInterval(interval);
    }, [isAgentPanelOpen, playersState]);

    useEffect(() => {
        if (playerChatBodyRef.current) {
            playerChatBodyRef.current.scrollTop = playerChatBodyRef.current.scrollHeight;
        }
    }, [currentPlayer?.messages]);

    useEffect(() => {
        if (agentChatBodyRef.current) {
            agentChatBodyRef.current.scrollTop = agentChatBodyRef.current.scrollHeight;
        }
    }, [activeAgentChat?.messages]);

    // --- PLAYER MANAGEMENT & PASSCODE ---
    const handlePlayerSelect = (playerId: string) => {
        if (!playersState) return;
        setLobbyMessage('');
        const player = playersState[playerId];
        if (player.isActive && player.id !== currentPlayerId) {
            setLobbyMessage("This player slot is currently in use by another person.");
            return;
        }
        setSelectedPlayerForLogin(playerId);

        if (player.passcode === null) {
            const newPasscode = Math.floor(1000 + Math.random() * 9000).toString();
            setGeneratedPasscode(newPasscode);
            updateGameState(draft => {
                if(draft.players[playerId].passcode === null) {
                    draft.players[playerId].passcode = newPasscode;
                }
            });
            setIsNewPasscodeModalOpen(true);
        } else {
            setPasscodeInput('');
            setPasscodeError('');
            setIsForgotPasswordMode(false);
            setMobileNumberInput('');
            setMobileNumberError('');
            setIsPasscodeModalOpen(true);
        }
    };

    const handleNewPasscodeContinue = () => {
        if (selectedPlayerForLogin) {
            updateGameState(draft => {
                draft.players[selectedPlayerForLogin].isActive = true;
            });
            setCurrentPlayerId(selectedPlayerForLogin);
            setIsNewPasscodeModalOpen(false);
            setGeneratedPasscode(null);
        }
    };
    
    const handleNewPasscodeCancel = () => {
        if (selectedPlayerForLogin) {
            updateGameState(draft => {
                 draft.players[selectedPlayerForLogin].passcode = null;
            });
        }
        setIsNewPasscodeModalOpen(false);
        setGeneratedPasscode(null);
        setSelectedPlayerForLogin(null);
    };

    const handlePasscodeLogin = () => {
        if (!selectedPlayerForLogin || !playersState) return;
        const player = playersState[selectedPlayerForLogin];
        if (player.passcode === passcodeInput) {
            updateGameState(draft => {
                draft.players[selectedPlayerForLogin].isActive = true;
            });
            setCurrentPlayerId(selectedPlayerForLogin);
            setIsPasscodeModalOpen(false);
            setPasscodeInput('');
        } else {
            setPasscodeError('Incorrect passcode. Please try again.');
            setPasscodeInput('');
        }
    };

    const handleForgotPasswordClick = () => {
        setPasscodeError('');
        setMobileNumberError('');
        setMobileNumberInput('');
        setIsForgotPasswordMode(true);
    };

    const handleRequestReset = () => {
        if (!selectedPlayerForLogin) return;

        if (!/^\d{11}$/.test(mobileNumberInput)) {
            setMobileNumberError('Please enter a valid 11-digit mobile number.');
            return;
        }
        setMobileNumberError('');

        updateGameState(draft => {
            if (!draft.passcodeResetRequests.some(req => req.playerId === selectedPlayerForLogin)) {
                 draft.passcodeResetRequests.push({ playerId: selectedPlayerForLogin, mobileNumber: mobileNumberInput });
            }
        });
        
        setIsPasscodeModalOpen(false);
        setIsForgotPasswordMode(false);
        setMobileNumberInput('');
        setLobbyMessage("Password Reset is now pending: Agent's approval needed.");
        setTimeout(() => setLobbyMessage(''), 5000);
        setSelectedPlayerForLogin(null);
    };


    const handleBackToLobby = () => {
        if (!currentPlayerId) return;
        updateGameState(draft => {
            draft.players[currentPlayerId].isActive = false;
        });
        setCurrentPlayerId(null);
        setCurrentBet(null);
        setLastWin(0);
        setWinningCells([]);
    };

    // --- GAME LOGIC ---
    const handleBetSelect = (amount: number) => {
        if (spinning || lastWin > 0) return;
        if (balance >= amount) {
            setCurrentBet(amount);
            setMessage(`Bet set to ₱${amount}`);
        } else {
            setMessage('Not enough balance for this bet.');
            setShakeBalance(true);
            setTimeout(() => setShakeBalance(false), 500);
        }
    };

    const handleMaxBet = () => {
        if (spinning || lastWin > 0) return;
        if (balance > 0) {
            setCurrentBet(balance);
            setMessage('Max Bet! Good luck!');
        } else {
            setMessage('Not enough to place a bet!');
            setShakeBalance(true);
            setTimeout(() => setShakeBalance(false), 500);
        }
    };
    
    const generateWinningGrid = () => {
        const grid = generateRandomGrid(); // Start with a random grid for variety
        const winType = Math.floor(Math.random() * 3); // 0: row, 1: column, 2: diagonal
        const winSymbol = SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)];

        if (winType === 0) { // Force a row win
            const rowIndex = Math.floor(Math.random() * GRID_SIZE);
            for (let j = 0; j < GRID_SIZE; j++) {
                grid[rowIndex][j] = winSymbol;
            }
        } else if (winType === 1) { // Force a column win
            const colIndex = Math.floor(Math.random() * GRID_SIZE);
            for (let i = 0; i < GRID_SIZE; i++) {
                grid[i][colIndex] = winSymbol;
            }
        } else { // Force a diagonal win
            if (Math.random() < 0.5) { // Top-left to bottom-right
                 for (let i = 0; i < GRID_SIZE; i++) {
                    grid[i][i] = winSymbol;
                 }
            } else { // Top-right to bottom-left
                 for (let i = 0; i < GRID_SIZE; i++) {
                    grid[i][GRID_SIZE - 1 - i] = winSymbol;
                 }
            }
        }
        return grid;
    };


    const handleSpin = () => {
        if (!currentBet || !currentPlayerId) {
            setMessage('Please place a bet first!');
            return;
        }
        if (balance < currentBet) {
            setMessage('Not enough credits!');
            setShakeBalance(true);
            setTimeout(() => setShakeBalance(false), 500);
            return;
        }

        setSpinning(true);
        const jackpotContribution = currentBet * JACKPOT_CONTRIBUTION_RATE;
        
        updateGameState(draft => {
            draft.progressiveJackpot += jackpotContribution;
            draft.players[currentPlayerId].balance -= currentBet;
        });

        setLastWin(0);
        setWinningCells([]);
        setMessage('Spinning...');

        setTimeout(() => {
            let newGrid: string[][];
            const playerWinProb = currentPlayer?.winProbability ?? 0.1;

            if (Math.random() < playerWinProb) {
                newGrid = generateWinningGrid();
            } else {
                newGrid = generateRandomGrid();
            }
            
            setGrid(newGrid);

            const { totalWin, newWinningCells, isJackpot } = checkWin(newGrid, currentBet);
            
            if (isJackpot) {
                const jackpotWinAmount = progressiveJackpot;
                setGambleAmount(jackpotWinAmount);
                setLastWin(jackpotWinAmount);
                setMessage(`🎉 JACKPOT! Collect ₱${Math.floor(jackpotWinAmount)}! 🎉`);
                setWinningCells(newWinningCells);
                updateGameState(draft => {
                     draft.progressiveJackpot = INITIAL_JACKPOT;
                });
                setWinCelebration('jackpot');
            } else if (totalWin > 0) {
                // Don't add to balance yet, wait for gamble or collect decision
                setGambleAmount(totalWin);
                setLastWin(totalWin);
                setMessage(`You won ₱${totalWin}! Gamble or Collect?`);
                setWinningCells(newWinningCells);
                
                if (totalWin >= currentBet * MEGA_WIN_MULTIPLIER) {
                    setWinCelebration('mega');
                } else if (totalWin >= currentBet * BIG_WIN_MULTIPLIER) {
                    setWinCelebration('big');
                }
            } else {
                setMessage('Try again!');
            }
            setSpinning(false);
        }, 1000);
    };

    const checkWin = (currentGrid: string[][], bet: number) => {
        let totalWin = 0;
        let isJackpot = false;
        const newWinningCells: [number, number][] = [];

        const addWinningCells = (indices: [number, number][]) => {
            indices.forEach(index => {
                if (!newWinningCells.some(cell => cell[0] === index[0] && cell[1] === index[1])) {
                    newWinningCells.push(index);
                }
            });
        };
        
        // Check for Jackpot on middle row
        if (currentGrid[1][0] === '7' && currentGrid[1][1] === '7' && currentGrid[1][2] === '7') {
            isJackpot = true;
            addWinningCells([[1, 0], [1, 1], [1, 2]]);
            return { totalWin: 0, newWinningCells, isJackpot };
        }

        // Check rows (Horizontal - x3 multiplier)
        for (let i = 0; i < GRID_SIZE; i++) {
            if (currentGrid[i][0] === currentGrid[i][1] && currentGrid[i][1] === currentGrid[i][2]) {
                totalWin += bet * 3;
                addWinningCells([[i, 0], [i, 1], [i, 2]]);
            }
        }

        // Check columns (Vertical - x2 multiplier)
        for (let j = 0; j < GRID_SIZE; j++) {
            if (currentGrid[0][j] === currentGrid[1][j] && currentGrid[1][j] === currentGrid[2][j]) {
                totalWin += bet * 2;
                addWinningCells([[0, j], [1, j], [2, j]]);
            }
        }

        // Check diagonals (Diagonal - x1 multiplier)
        if (currentGrid[0][0] === currentGrid[1][1] && currentGrid[1][1] === currentGrid[2][2]) {
            totalWin += bet * 1;
            addWinningCells([[0, 0], [1, 1], [2, 2]]);
        }
        if (currentGrid[0][2] === currentGrid[1][1] && currentGrid[1][1] === currentGrid[2][0]) {
            totalWin += bet * 1;
            addWinningCells([[0, 2], [1, 1], [2, 0]]);
        }
        
        return { totalWin, newWinningCells, isJackpot };
    };


    // --- GAMBLE FEATURE LOGIC ---
    const handleGamble = () => {
        if (lastWin > 0) {
            setIsGambleModalOpen(true);
        }
    };

    const handleCollect = () => {
        if (!currentPlayerId) return;
        updateGameState(draft => {
            const player = draft.players[currentPlayerId];
            player.totalWinnings += lastWin;
            player.winningsTimestamp = Date.now(); // Start forfeiture timer
        });
        setMessage(`₱${Math.floor(lastWin)} added to Total Winnings!`);
        setLastWin(0);
        setWinningCells([]);
        setWinCelebration(null);
    };

    const handleGambleChoice = (choice: 'red' | 'black') => {
        if (!currentPlayerId) return;
        
        const success = Math.random() < 0.5; // 50% chance
        setIsGambleModalOpen(false);
        if (success) {
            const doubledWin = gambleAmount * 2;
            updateGameState(draft => {
                const player = draft.players[currentPlayerId];
                player.totalWinnings += doubledWin;
                player.winningsTimestamp = Date.now(); // Start forfeiture timer
            });
            setMessage(`Gamble WIN! ₱${doubledWin} added to Total Winnings! 🎉`);
        } else {
            // Balance already reduced by bet, so no change needed.
            setMessage('Gamble LOST! Better luck next time.');
        }
        setLastWin(0);
        setGambleAmount(0);
        setWinningCells([]);
        setWinCelebration(null);
    };


    // --- MODAL & FUNDS LOGIC ---
    const openAddFundsModal = () => {
        setCopyButtonText('Copy');
        setTransactionRef('');
        setVerificationMessage('');
        setIsVerifying(false);
        setIsAddFundsModalOpen(true);
    };

    const handleCopy = () => {
        navigator.clipboard.writeText('09161517995');
        setCopyButtonText('Copied!');
        setTimeout(() => setCopyButtonText('Copy'), 2000);
    };

    const handleConfirmPayment = () => {
        if (!transactionRef.trim() || !currentPlayerId) {
            setVerificationMessage('Please enter a reference number.');
            return;
        }
        setIsVerifying(true);
        setVerificationMessage('Verifying payment, please wait...');

        setTimeout(() => {
            updateGameState(draft => {
                const newRequest: PendingRequest = { playerId: currentPlayerId, ref: transactionRef.trim() };
                draft.pendingFundRequests.push(newRequest);
            });
            setIsVerifying(false);
            setVerificationMessage('Request submitted! An agent will review it shortly.');
            setTimeout(() => setIsAddFundsModalOpen(false), 2000);
        }, 1500);
    };

    const openWinningsModal = () => {
        if (totalWinnings > 0) {
            setWinningsModalStep('options');
            setGcashNumberInput('');
            setGcashNumberError('');
            setWithdrawalAmount(null);
            setIsWinningsModalOpen(true);
        }
    };

    const openWinningsFlow = () => {
        if (pendingWithdrawalAmount > 0) {
            setIsWithdrawalHistoryModalOpen(true);
        } else if (totalWinnings > 0) {
            openWinningsModal();
        }
    };

    const handleUseWinnings = () => {
        if (!currentPlayerId || totalWinnings <= 0) return;
        updateGameState(draft => {
            const player = draft.players[currentPlayerId];
            player.balance += player.totalWinnings;
            player.totalWinnings = 0;
            player.winningsTimestamp = null; // Clear timer
        });
        setMessage(`₱${Math.floor(totalWinnings)} moved to your Balance!`);
        setIsWinningsModalOpen(false);
    };

    const handleInitiateWithdrawal = () => {
        setWinningsModalStep('select_amount');
    };
    
    const handleSelectWithdrawalAmount = (amount: number) => {
        if (amount < totalWinnings) {
            setWithdrawalArgs({ amount });
            setIsForfeitureWarningModalOpen(true);
        } else {
            setWithdrawalAmount(amount);
            setWinningsModalStep('withdraw');
        }
    };
    
    const handleConfirmPartialWithdrawal = () => {
        if (withdrawalArgs) {
            setWithdrawalAmount(withdrawalArgs.amount);
            setWinningsModalStep('withdraw');
            setWithdrawalArgs(null);
            setIsForfeitureWarningModalOpen(false);
        }
    };
    
    const handleCancelPartialWithdrawal = () => {
        setWithdrawalArgs(null);
        setIsForfeitureWarningModalOpen(false);
    };


    const handleConfirmWithdrawal = () => {
        if (!/^(09)\d{9}$/.test(gcashNumberInput)) {
            setGcashNumberError('Please enter a valid 11-digit GCash number starting with 09.');
            return;
        }
        setGcashNumberError('');

        if (!currentPlayerId || !withdrawalAmount || totalWinnings < withdrawalAmount) return;

        updateGameState(draft => {
            const remainingWinnings = totalWinnings - withdrawalAmount;

            const newRequest: WithdrawalRequest = {
                playerId: currentPlayerId,
                amount: withdrawalAmount,
                gcashNumber: gcashNumberInput,
                timestamp: new Date().toISOString(),
                status: 'pending',
            };

            draft.withdrawalRequests.push(newRequest);

            const player = draft.players[currentPlayerId];
            player.pendingWithdrawalAmount = withdrawalAmount;
            player.totalWinnings = remainingWinnings;
            // Reset the timer if there are remaining winnings, otherwise clear it
            player.winningsTimestamp = remainingWinnings > 0 ? Date.now() : null;
        });

        setMessage('Withdrawal request sent to agent for processing.');
        setIsWinningsModalOpen(false);
        setWithdrawalAmount(null);
    };


    // --- CHAT LOGIC ---
    const openChatModal = () => {
        if (!currentPlayerId) return;
        setIsChatModalOpen(true);
        updateGameState(draft => {
            draft.players[currentPlayerId].hasUnreadAgentMessages = false;
        });
    };

    const handlePlayerSendMessage = () => {
        if (!currentPlayerId || !playerChatInput.trim()) return;
        const newMessage: ChatMessage = { sender: 'player', text: playerChatInput.trim(), timestamp: Date.now() };
        updateGameState(draft => {
            const player = draft.players[currentPlayerId];
            player.messages.push(newMessage);
            player.hasUnreadPlayerMessages = true; // Notifies agent
        });
        setPlayerChatInput('');
    };

    const handleAgentSendMessage = () => {
        if (!activeAgentChatId || !agentChatInputs[activeAgentChatId]?.trim()) return;
        const newMessage: ChatMessage = { sender: 'agent', text: agentChatInputs[activeAgentChatId].trim(), timestamp: Date.now() };
        updateGameState(draft => {
            const player = draft.players[activeAgentChatId];
            player.messages.push(newMessage);
            player.hasUnreadAgentMessages = true; // Notifies player
        });
        // Clear input for that specific chat
        setAgentChatInputs(prev => ({ ...prev, [activeAgentChatId]: '' }));
    };
    
    const handleAgentChatInputChange = (text: string) => {
        if (!activeAgentChatId) return;
        setAgentChatInputs(prev => ({ ...prev, [activeAgentChatId]: text }));
    };

    const handleSelectAgentChat = (playerId: string) => {
        setActiveAgentChatId(playerId);
        updateGameState(draft => {
            draft.players[playerId].hasUnreadPlayerMessages = false;
        });
    };


    // --- AGENT LOGIC ---
    const openAgentLoginModal = () => {
        setAgentPasswordInput('');
        setAgentLoginError('');
        setIsAgentLoginModalOpen(true);
    };

    const handleAgentLogin = () => {
        if (agentPasswordInput === "@EeDyolc2662") {
            setIsAgentLoginModalOpen(false);
            setIsAgentPanelOpen(true);
            setAgentLoginError('');
            setAgentPasswordInput('');
            setActiveAgentChatId(null);
        } else {
            setAgentLoginError('Incorrect password. Please try again.');
        }
    };

    const handleDirectCreditAmountChange = (playerId: string, amount: string) => {
        const numericAmount = amount.replace(/[^0-9]/g, '');
        setDirectCreditAmounts(prev => ({ ...prev, [playerId]: numericAmount }));
    };

    const handleDirectCredit = (playerId: string) => {
        const amountStr = directCreditAmounts[playerId];
        if (!amountStr) return;

        const amount = parseInt(amountStr, 10);
        if (amount > 0) {
            updateGameState(draft => {
                 draft.players[playerId].balance += amount;
            });
            const newDirectCreditAmounts = { ...directCreditAmounts };
            delete newDirectCreditAmounts[playerId];
            setDirectCreditAmounts(newDirectCreditAmounts);
        }
    };

    const handleCreditAmountChange = (ref: string, amount: string) => {
        const numericAmount = amount.replace(/[^0-9]/g, '');
        setCreditAmounts(prev => ({ ...prev, [ref]: numericAmount }));
    };

    const handleCredit = (request: PendingRequest) => {
        const amount = parseInt(creditAmounts[request.ref] || '0', 10);
        if (amount > 0) {
            updateGameState(draft => {
                const playerToCredit = draft.players[request.playerId];
                if (playerToCredit) {
                    playerToCredit.balance += amount;
                }
                draft.pendingFundRequests = draft.pendingFundRequests.filter(r => r.ref !== request.ref);
            });
            const newCreditAmounts = { ...creditAmounts };
            delete newCreditAmounts[request.ref];
            setCreditAmounts(newCreditAmounts);
        }
    };

    const handleReject = (request: PendingRequest) => {
        updateGameState(draft => {
            draft.pendingFundRequests = draft.pendingFundRequests.filter(r => r.ref !== request.ref);
        });
    };

    const handleResetPasscode = (playerId: string) => {
        const newPasscode = Math.floor(1000 + Math.random() * 9000).toString();
        updateGameState(draft => {
            draft.players[playerId].passcode = newPasscode;
            draft.passcodeResetRequests = draft.passcodeResetRequests.filter(req => req.playerId !== playerId);
        });
        setNewlyResetPasscode({ playerId, passcode: newPasscode });
    };
    
    const handleTogglePlayerStatus = (playerId: string) => {
        updateGameState(draft => {
            const player = draft.players[playerId];
            if (!player) return;

            const newIsActive = !player.isActive;
            player.isActive = newIsActive;
            if (currentPlayerId === playerId && !newIsActive) {
                setCurrentPlayerId(null); // Boot self if agent deactivates
            }
        });
    };

    const handleWinProbabilityChange = (playerId: string, value: string) => {
        const probability = parseFloat(value);
        if (!isNaN(probability)) {
            updateGameState(draft => {
                draft.players[playerId].winProbability = probability;
            });
        }
    };

    const handleOpenResetConfirmation = (playerId: string) => {
        setPlayerToReset(playerId);
    };

    const handleCancelReset = () => {
        setPlayerToReset(null);
    };

    const handleConfirmResetPlayer = () => {
        if (!playerToReset) return;
        updateGameState(draft => {
            const initialPlayerState = getInitialGameState().players[playerToReset];
            draft.players[playerToReset] = initialPlayerState;
        });

        if (currentPlayerId === playerToReset) setCurrentPlayerId(null);
        if (activeAgentChatId === playerToReset) setActiveAgentChatId(null);
        setPlayerToReset(null);
    };

    const handleApproveWithdrawal = (requestToUpdate: WithdrawalRequest) => {
        updateGameState(draft => {
            const req = draft.withdrawalRequests.find(r => r.timestamp === requestToUpdate.timestamp && r.playerId === requestToUpdate.playerId);
            if (req) req.status = 'paid';
            draft.players[requestToUpdate.playerId].pendingWithdrawalAmount = 0;
        });
    };

    const handleRejectWithdrawal = (requestToReject: WithdrawalRequest) => {
        updateGameState(draft => {
            const playerToRefund = draft.players[requestToReject.playerId];
            if (playerToRefund) {
                playerToRefund.totalWinnings += requestToReject.amount;
                playerToRefund.winningsTimestamp = Date.now(); // Reset timer on refund
                playerToRefund.pendingWithdrawalAmount = 0;
            }
            const req = draft.withdrawalRequests.find(r => r.timestamp === requestToReject.timestamp && r.playerId === requestToReject.playerId);
            if (req) req.status = 'rejected';
        });
    };
    
    const handleOpenForfeitConfirmation = (playerId: string) => {
        setPlayerToForfeit(playerId);
    };
    
    const handleConfirmForfeitWinnings = () => {
        if (!playerToForfeit) return;
        updateGameState(draft => {
            draft.players[playerToForfeit].totalWinnings = 0;
            draft.players[playerToForfeit].winningsTimestamp = null;
        });
        setPlayerToForfeit(null);
    };


    // --- UI HELPERS & RENDER ---

    if (isInitializing) return <LoadingScreen />;
    if (error) return <ErrorScreen message={error} />;
    if (!gameState || !playersState) return <ErrorScreen message="Could not load game data." />;
    
    const getMessageClassName = () => {
        if (lastWin > 0) return 'message-display win-message';
        if (message.includes('Not enough') || message.includes('place a bet')) return 'message-display error-message';
        return 'message-display';
    }
    
    const isWinningCell = (r_idx: number, c_idx: number) => {
        return winningCells.some(([r,c]) => r === r_idx && c === c_idx);
    }
    
    const rulesModal = (
        <>
            {isRulesModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content rules-modal-content">
                        <h2>Game Rules</h2>
                        
                        <p>Welcome to Number Slots! Here’s everything you need to know to play and win.</p>

                        <h3>Understanding Your Funds</h3>
                        <ul>
                            <li><strong>Balance:</strong> This is your money for placing bets. It increases when you 'Add Funds' or transfer from winnings. If it runs out, you can refill it from your winnings.</li>
                            <li><strong>Total Winnings:</strong> All prizes are collected here. These funds are kept separate from your 'Balance' and can be withdrawn or used to refill your balance.</li>
                        </ul>

                        <h3>How to Play</h3>
                        <ul>
                            <li><strong>Select Player:</strong> Choose an 'AVAILABLE' player slot from the lobby.</li>
                            <li><strong>Add Funds:</strong> Click the '+' button to add funds to your 'Balance' for betting.</li>
                            <li><strong>Set Your Bet:</strong> Choose a bet amount. Your bet must be less than or equal to your 'Balance'.</li>
                            <li><strong>Spin:</strong> Hit 'SPIN'. The bet amount is deducted from your 'Balance'.</li>
                        </ul>

                        <h3>Payouts</h3>
                        <ul>
                            <li><strong>Horizontal Line:</strong> Match 3 for a prize of <strong>3x</strong> your bet.</li>
                            <li><strong>Vertical Line:</strong> Match 3 for a prize of <strong>2x</strong> your bet.</li>
                            <li><strong>Diagonal Line:</strong> Match 3 for a prize of <strong>1x</strong> your bet.</li>
                            <li>Wins on multiple lines are added together for a total prize amount.</li>
                        </ul>
                        
                        <h3>Special Features & Winnings</h3>
                        <ul>
                            <li><strong>Progressive Jackpot:</strong> Win the entire jackpot by landing <strong>three '7's (7-7-7) on the middle row</strong>.</li>
                            <li><strong>Collect:</strong> After any win, you must click <strong>Collect</strong>. This action adds the prize money to your 'Total Winnings' display.</li>
                            <li><strong>Gamble Option:</strong> After a regular win, you can 'Gamble' for a 50/50 chance to double the prize. A win adds the doubled amount to 'Total Winnings'; a loss forfeits it.</li>
                            <li><strong>Managing Your Winnings:</strong> Click the "Withdraw" button to open the winnings menu.
                                <ul>
                                    <li><strong>Use Winnings to Play:</strong> Move your entire 'Total Winnings' to your betting 'Balance'.</li>
                                    <li><strong>Withdraw to GCash:</strong> Request a withdrawal for preset amounts (e.g., ₱10, ₱20) or your entire winnings.</li>
                                    <li><strong>Partial Withdrawals:</strong> If you only withdraw some winnings, the rest <strong>stays</strong> in your 'Total Winnings' balance.</li>
                                    <li><strong>Zero Balance Refill:</strong> If your betting 'Balance' hits zero while you have winnings, you'll be prompted to use them to keep playing.</li>
                                </ul>
                            </li>
                        </ul>


                        <h3>Player Accounts</h3>
                        <ul>
                            <li><strong>Passcode:</strong> New players get a 4-digit passcode. <strong>Save it!</strong> You need it to log in.</li>
                            <li><strong>Forgot Passcode:</strong> Use this feature to request a reset from an agent if you lose your passcode.</li>
                        </ul>

                        <h3>Fair Play & Withdrawals</h3>
                        <ul>
                          <li><strong>24-Hour Rule:</strong> To ensure player slots remain available, you must withdraw all funds within 24 hours after playing. <strong>Winnings left on an inactive account may be forfeited to free up the slot.</strong></li>
                        </ul>

                        <div className="modal-actions">
                            <button onClick={() => setIsRulesModalOpen(false)} className="bet-btn">Close</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    const featureModals = (
        <>
            {winCelebration && (
                 <div className="modal-overlay" onClick={() => setWinCelebration(null)}>
                    <div className={`win-celebration-modal ${winCelebration}`}>
                         <div className="win-celebration-content">
                             <h2>{winCelebration === 'jackpot' ? 'JACKPOT!' : (winCelebration === 'mega' ? 'MEGA WIN!' : 'BIG WIN!')}</h2>
                             <p>You Won ₱{Math.floor(lastWin)}</p>
                         </div>
                    </div>
                </div>
            )}
            {isGambleModalOpen && (
                 <div className="modal-overlay">
                     <div className="modal-content">
                         <h2>Double or Nothing!</h2>
                         <p>You won <strong>₱{gambleAmount}</strong>. Risk it for a chance to win <strong>₱{gambleAmount * 2}</strong>?</p>
                         <div className="gamble-options">
                            <button onClick={() => handleGambleChoice('red')} className="gamble-btn red-card">
                                Red
                            </button>
                             <button onClick={() => handleGambleChoice('black')} className="gamble-btn black-card">
                                Black
                             </button>
                         </div>
                     </div>
                 </div>
            )}
        </>
    );

    const withdrawalHistoryModal = (
        <>
            {isWithdrawalHistoryModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Withdrawal Status</h2>
                        <div className="requests-list">
                            {withdrawalRequests.filter(r => r.playerId === currentPlayerId).length > 0 ? (
                                withdrawalRequests
                                    .filter(r => r.playerId === currentPlayerId)
                                    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                                    .map(request => (
                                        <div key={request.timestamp} className="history-item">
                                            <div className="history-info">
                                                <span>Amount: <strong>₱{Math.floor(request.amount)}</strong></span>
                                                <span className="history-detail">GCash: {request.gcashNumber.slice(0, 4)}*******</span>
                                                <span className="history-detail">Date: {new Date(request.timestamp).toLocaleDateString()}</span>
                                            </div>
                                            <div className={`history-status status-${request.status}`}>
                                                {request.status === 'pending' ? 'Processing' : request.status === 'paid' ? 'Paid' : 'Rejected'}
                                            </div>
                                        </div>
                                    ))
                            ) : (
                                <p>No withdrawal history found.</p>
                            )}
                        </div>
                        <div className="modal-actions">
                            <button onClick={() => setIsWithdrawalHistoryModalOpen(false)} className="bet-btn">Close</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    const winningsModal = (
        <>
            {isWinningsModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content winnings-modal-content">
                        {winningsModalStep === 'options' && (
                            <>
                                <h2>Manage Your Winnings</h2>
                                <p>You have <strong>₱{Math.floor(totalWinnings)}</strong> in winnings. What would you like to do?</p>
                                <div className="modal-actions">
                                    <button onClick={handleUseWinnings} className="bet-btn confirm-payment-btn">Use Winnings to Play</button>
                                    <button onClick={handleInitiateWithdrawal} className="bet-btn">Withdraw via GCash</button>
                                    <button onClick={() => { setIsWinningsModalOpen(false); setIsWithdrawalHistoryModalOpen(true); }} className="bet-btn view-history-btn">View Withdrawal Status</button>
                                    <button onClick={() => setIsWinningsModalOpen(false)} className="bet-btn modal-btn-cancel">Cancel</button>
                                </div>
                            </>
                        )}
                        {winningsModalStep === 'select_amount' && (
                             <>
                                <h2>Select Withdrawal Amount</h2>
                                <p>You have <strong>₱{Math.floor(totalWinnings)}</strong> in winnings.</p>
                                <div className="withdraw-options">
                                    {[10, 20, 50, 100].map(amount => (
                                        <button
                                            key={amount}
                                            className="bet-btn"
                                            disabled={totalWinnings < amount}
                                            onClick={() => handleSelectWithdrawalAmount(amount)}
                                        >
                                            ₱{amount}
                                        </button>
                                    ))}
                                    <button
                                        className="bet-btn max-bet-btn"
                                        onClick={() => handleSelectWithdrawalAmount(totalWinnings)}
                                    >
                                        Withdraw All
                                    </button>
                                </div>
                                <div className="modal-actions">
                                    <button onClick={() => setWinningsModalStep('options')} className="bet-btn modal-btn-cancel">Back</button>
                                </div>
                            </>
                        )}
                        {winningsModalStep === 'withdraw' && (
                            <>
                                <h2>Withdraw Winnings</h2>
                                <p>Enter your GCash number to withdraw <strong>₱{Math.floor(withdrawalAmount || 0)}</strong>. An agent will process your request.</p>
                                <div className="withdraw-form">
                                    <input
                                        type="tel"
                                        className="ref-input"
                                        placeholder="09XXXXXXXXX"
                                        maxLength={11}
                                        value={gcashNumberInput}
                                        onChange={(e) => setGcashNumberInput(e.target.value.replace(/[^0-9]/g, ''))}
                                        onKeyPress={(e) => e.key === 'Enter' && handleConfirmWithdrawal()}
                                    />
                                    {gcashNumberError && <div className="error-message agent-error">{gcashNumberError}</div>}
                                </div>
                                <div className="modal-actions modal-actions-horizontal">
                                    <button onClick={handleConfirmWithdrawal} className="bet-btn confirm-payment-btn">Confirm</button>
                                    <button onClick={() => setWinningsModalStep('select_amount')} className="bet-btn modal-btn-cancel">Back</button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
             {isForfeitureWarningModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Withdrawal Warning</h2>
                        <p className="passcode-warning forfeiture-warning">
                            You are about to make a partial withdrawal. Any winnings left in your account for more than <strong>24 hours</strong> may be forfeited.
                        </p>
                        <p>Do you wish to continue?</p>
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmPartialWithdrawal} className="bet-btn confirm-payment-btn">Continue</button>
                            <button onClick={handleCancelPartialWithdrawal} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    const playerChatModal = (
        <>
        {isChatModalOpen && currentPlayer && (
            <div className="modal-overlay">
                <div className="modal-content chat-modal-content">
                    <h2>Chat with Agent</h2>
                    <div className="chat-messages" ref={playerChatBodyRef}>
                        {currentPlayer.messages.length === 0 ? (
                            <p className="chat-empty-message">No messages yet. Say hi!</p>
                        ) : (
                            currentPlayer.messages.map((msg, index) => (
                                <div key={index} className={`chat-message ${msg.sender}`}>
                                    <div className="chat-message-bubble">
                                        <span className="chat-message-text">{msg.text}</span>
                                        <span className="chat-message-time">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                    <div className="chat-input-area">
                        <input
                            type="text"
                            className="ref-input"
                            placeholder="Type your message..."
                            value={playerChatInput}
                            onChange={(e) => setPlayerChatInput(e.target.value)}
                            onKeyPress={(e) => e.key === 'Enter' && handlePlayerSendMessage()}
                        />
                        <button onClick={handlePlayerSendMessage} className="bet-btn send-btn">Send</button>
                    </div>
                    <div className="modal-actions">
                        <button onClick={() => setIsChatModalOpen(false)} className="bet-btn modal-btn-cancel">Close</button>
                    </div>
                </div>
            </div>
        )}
        </>
    );

    const passcodeModals = (
        <>
           {isNewPasscodeModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Your New Passcode</h2>
                        <p className="passcode-warning">Save this passcode! You'll need it to log in next time.</p>
                        <div className="passcode-display">{generatedPasscode}</div>
                        <div className="modal-actions modal-actions-horizontal">
                             <button onClick={handleNewPasscodeContinue} className="bet-btn confirm-payment-btn">I've Saved It</button>
                             <button onClick={handleNewPasscodeCancel} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
           )}
           {isPasscodeModalOpen && (
                 <div className="modal-overlay">
                    <div className="modal-content passcode-modal">
                        {!isForgotPasswordMode ? (
                           <>
                                <h2>Enter Passcode for {selectedPlayerForLogin}</h2>
                                <input
                                    type="tel" pattern="[0-9]*" maxLength={4}
                                    className="ref-input passcode-input" placeholder="4-digit passcode"
                                    value={passcodeInput} onChange={(e) => setPasscodeInput(e.target.value.replace(/[^0-9]/g, ''))}
                                    onKeyPress={(e) => e.key === 'Enter' && handlePasscodeLogin()}
                                />
                                {passcodeError && <div className="error-message agent-error">{passcodeError}</div>}
                                <div className="modal-actions">
                                    <button onClick={handlePasscodeLogin} className="bet-btn">Login</button>
                                    <button onClick={() => setIsPasscodeModalOpen(false)} className="bet-btn modal-btn-cancel">Cancel</button>
                                </div>
                                <button onClick={handleForgotPasswordClick} className="forgot-passcode-btn">Forgot Passcode?</button>
                           </>
                        ) : (
                            <>
                                <h2>Reset Passcode</h2>
                                <p>Enter your 11-digit mobile number. The reset passcode will be sent after agent approval.</p>
                                <input
                                    type="tel"
                                    className="ref-input"
                                    placeholder="e.g., 09123456789"
                                    maxLength={11}
                                    value={mobileNumberInput}
                                    onChange={(e) => setMobileNumberInput(e.target.value.replace(/[^0-9]/g, ''))}
                                    onKeyPress={(e) => e.key === 'Enter' && handleRequestReset()}
                                />
                                {mobileNumberError && <div className="error-message agent-error">{mobileNumberError}</div>}
                                <div className="modal-actions">
                                    <button onClick={handleRequestReset} className="bet-btn">Request Reset</button>
                                    <button onClick={() => setIsForgotPasswordMode(false)} className="bet-btn modal-btn-cancel">Back to Login</button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
           )}
        </>
    );

    const agentModals = (
        <>
            {isAgentLoginModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Agent Login</h2>
                        <input
                            type="password" className="ref-input" placeholder="Enter password"
                            value={agentPasswordInput} onChange={(e) => setAgentPasswordInput(e.target.value)}
                            onKeyPress={(e) => e.key === 'Enter' && handleAgentLogin()}
                        />
                        {agentLoginError && <div className="error-message agent-error">{agentLoginError}</div>}
                        <div className="modal-actions">
                            <button onClick={handleAgentLogin} className="bet-btn">Login</button>
                            <button onClick={() => setIsAgentLoginModalOpen(false)} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
            {isAgentPanelOpen && (
                <div className="modal-overlay">
                    <div className="modal-content agent-panel">
                        <h2>Agent Panel</h2>
                        
                        <div className="agent-panel-section">
                            <h3 className="requests-section-header">Player Dashboard</h3>
                            <div className="dashboard-list">
                                {Object.values(playersState).map(player => {
                                    const timerValue = timers[player.id] || 'N/A';
                                    const isForfeitable = timerValue === 'Ready to Forfeit';
                                    const isTimerActive = timerValue !== 'N/A' && !isForfeitable;
                                    let timerClass = 'forfeiture-timer';
                                    if (isTimerActive) {
                                       const hoursLeft = parseInt(timerValue.split(':')[0], 10);
                                       if(hoursLeft < 1) timerClass += ' critical';
                                       else if (hoursLeft < 6) timerClass += ' warning';
                                    }


                                    return (
                                        <div key={player.id} className="dashboard-item">
                                            <div className="dashboard-item-row dashboard-item-title">
                                                <span className="dashboard-item-label">Player</span>
                                                <strong>{player.id}</strong>
                                            </div>

                                            <div className="dashboard-item-row">
                                                <span className="dashboard-item-label">Balance</span>
                                                <span className="player-balance">₱{Math.floor(player.balance)}</span>
                                            </div>

                                            <div className="dashboard-item-row">
                                                <span className="dashboard-item-label">Winnings</span>
                                                <span className="player-winnings">₱{Math.floor(player.totalWinnings)}</span>
                                            </div>
                                            
                                            <div className="dashboard-item-row">
                                                <span className="dashboard-item-label">Forfeiture Timer</span>
                                                <div className="forfeiture-controls">
                                                    <span className={timerClass}>{timerValue}</span>
                                                    <button
                                                        onClick={() => handleOpenForfeitConfirmation(player.id)}
                                                        className="request-btn forfeit-btn"
                                                        disabled={!isForfeitable}
                                                    >
                                                        Forfeit
                                                    </button>
                                                </div>
                                            </div>

                                            <div className="dashboard-item-row">
                                                <span className="dashboard-item-label">Win %</span>
                                                <div className="win-prob-control">
                                                    <select
                                                        className="win-prob-select"
                                                        value={player.winProbability}
                                                        onChange={(e) => handleWinProbabilityChange(player.id, e.target.value)}
                                                    >
                                                        <option value={0.1}>10%</option>
                                                        <option value={0.2}>20%</option>
                                                        <option value={0.3}>30%</option>
                                                        <option value={0.5}>50%</option>
                                                    </select>
                                                </div>
                                            </div>
                                            
                                            <div className="dashboard-item-row">
                                                <span className="dashboard-item-label">Add Trial Funds</span>
                                                <div className="direct-credit-controls">
                                                    <input
                                                        type="text"
                                                        className="credit-amount-input"
                                                        placeholder="Amount"
                                                        value={directCreditAmounts[player.id] || ''}
                                                        onChange={(e) => handleDirectCreditAmountChange(player.id, e.target.value)}
                                                    />
                                                    <button
                                                        onClick={() => handleDirectCredit(player.id)}
                                                        className="request-btn approve-btn"
                                                        disabled={!directCreditAmounts[player.id] || parseInt(directCreditAmounts[player.id], 10) <= 0}
                                                    >
                                                        Credit
                                                    </button>
                                                </div>
                                            </div>

                                            <div className="dashboard-actions">
                                                <button
                                                    onClick={() => handleTogglePlayerStatus(player.id)}
                                                    className={`request-btn toggle-status-btn ${player.isActive ? 'set-available' : 'set-active'}`}
                                                >
                                                    {player.isActive ? 'Set Available' : 'Set Active'}
                                                </button>
                                                <button
                                                    onClick={() => handleOpenResetConfirmation(player.id)}
                                                    className="request-btn reset-player-btn"
                                                >
                                                    Reset
                                                </button>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        </div>

                        <div className="agent-panel-section">
                            <h3 className="requests-section-header">Fund Requests</h3>
                            <div className="requests-list">
                                {pendingRequests.length > 0 ? (
                                    pendingRequests.map(request => (
                                        <div key={request.ref} className="request-item">
                                            <div className="request-info">
                                                <span className="request-player-id">{request.playerId}</span>
                                                <span className="request-ref" title={request.ref}>{request.ref}</span>
                                            </div>
                                            <div className="request-actions">
                                                <input type="text" className="credit-amount-input" placeholder="Amount"
                                                    value={creditAmounts[request.ref] || ''}
                                                    onChange={(e) => handleCreditAmountChange(request.ref, e.target.value)}
                                                />
                                                <button onClick={() => handleCredit(request)} className="request-btn approve-btn">Credit</button>
                                                <button onClick={() => handleReject(request)} className="request-btn reject-btn">Reject</button>
                                            </div>
                                        </div>
                                    ))
                                ) : ( <p>No pending fund requests.</p> )}
                            </div>
                        </div>

                        <div className="agent-panel-section">
                            <h3 className="requests-section-header">Withdrawal Requests</h3>
                            <div className="requests-list">
                                {withdrawalRequests.filter(r => r.status === 'pending').length > 0 ? (
                                    withdrawalRequests.filter(r => r.status === 'pending').map(request => {
                                        const player = playersState[request.playerId];
                                        return (
                                            <div key={request.timestamp} className="request-item">
                                                <div className="request-info withdrawal-info">
                                                    <div className="withdrawal-header">
                                                        <span className="request-player-id"><strong>{request.playerId}</strong></span>
                                                        <span className="request-ref" title={request.gcashNumber}>{request.gcashNumber}</span>
                                                    </div>
                                                    <div className="withdrawal-details">
                                                        <div className="detail-item">
                                                            <span>Request Amount</span>
                                                            <strong>₱{Math.floor(request.amount)}</strong>
                                                        </div>
                                                        {player && (
                                                            <>
                                                                <div className="detail-item">
                                                                    <span>Current Balance</span>
                                                                    <strong>₱{Math.floor(player.balance)}</strong>
                                                                </div>
                                                                <div className="detail-item">
                                                                    <span>Current Winnings</span>
                                                                    <strong>₱{Math.floor(player.totalWinnings)}</strong>
                                                                </div>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="request-actions">
                                                    <button onClick={() => handleApproveWithdrawal(request)} className="request-btn approve-btn">Paid</button>
                                                    <button onClick={() => handleRejectWithdrawal(request)} className="request-btn reject-btn">Reject</button>
                                                </div>
                                            </div>
                                        );
                                    })
                                ) : ( <p>No pending withdrawal requests.</p> )}
                            </div>
                        </div>


                        <div className="agent-panel-section">
                            <h3 className="requests-section-header">Passcode Reset Requests</h3>
                            <div className="requests-list">
                                {passcodeResetRequests.length > 0 ? (
                                    passcodeResetRequests.map(request => (
                                        <div key={request.playerId} className="request-item">
                                            <div className="request-info">
                                                <span className="request-player-id">Player: <strong>{request.playerId}</strong></span>
                                                <span className="request-ref" title={request.mobileNumber}>Mobile: {request.mobileNumber}</span>
                                            </div>
                                            <div className="request-actions">
                                                <button onClick={() => handleResetPasscode(request.playerId)} className="request-btn reset-btn">Reset Passcode</button>
                                            </div>
                                        </div>
                                    ))
                                ) : ( <p>No passcode reset requests.</p> )}
                            </div>
                        </div>

                        <div className="agent-panel-section">
                            <h3 className="requests-section-header">Live Chat</h3>
                            <div className="agent-chat-container">
                                <div className="agent-chat-player-list">
                                    {Object.values(playersState).map(player => (
                                        <button
                                            key={player.id}
                                            className={`agent-chat-player-item ${activeAgentChatId === player.id ? 'active' : ''}`}
                                            onClick={() => handleSelectAgentChat(player.id)}
                                        >
                                            {player.id}
                                            {player.hasUnreadPlayerMessages && <span className="notification-dot"></span>}
                                        </button>
                                    ))}
                                </div>
                                <div className="agent-chat-window">
                                    {activeAgentChat ? (
                                        <>
                                            <div className="chat-messages" ref={agentChatBodyRef}>
                                                {activeAgentChat.messages.length === 0 ? (
                                                    <p className="chat-empty-message">No messages with {activeAgentChat.id} yet.</p>
                                                ) : (
                                                    activeAgentChat.messages.map((msg, index) => (
                                                        <div key={index} className={`chat-message ${msg.sender}`}>
                                                            <div className="chat-message-bubble">
                                                                <span className="chat-message-text">{msg.text}</span>
                                                                <span className="chat-message-time">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                            </div>
                                                        </div>
                                                    ))
                                                )}
                                            </div>
                                            <div className="chat-input-area">
                                                <input
                                                    type="text"
                                                    className="ref-input"
                                                    placeholder={`Reply to ${activeAgentChat.id}...`}
                                                    value={agentChatInputs[activeAgentChat.id] || ''}
                                                    onChange={(e) => handleAgentChatInputChange(e.target.value)}
                                                    onKeyPress={(e) => e.key === 'Enter' && handleAgentSendMessage()}
                                                />
                                                <button onClick={handleAgentSendMessage} className="bet-btn send-btn">Send</button>
                                            </div>
                                        </>
                                    ) : (
                                        <div className="agent-chat-placeholder">
                                            <p>Select a player to start chatting.</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                        
                        <div className="modal-actions">
                            <button onClick={() => setIsAgentPanelOpen(false)} className="bet-btn modal-btn-cancel">Close Panel</button>
                        </div>
                    </div>
                </div>
            )}
             {newlyResetPasscode && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Passcode Reset</h2>
                        <p>New passcode for <strong>{newlyResetPasscode.playerId}</strong>:</p>
                        <div className="passcode-display">{newlyResetPasscode.passcode}</div>
                        <p className="passcode-warning">Provide this to the player securely.</p>
                        <div className="modal-actions">
                            <button onClick={() => setNewlyResetPasscode(null)} className="bet-btn">Done</button>
                        </div>
                    </div>
                </div>
            )}
             {playerToReset && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Confirm Player Reset</h2>
                        <p>
                            Are you sure you want to completely reset <strong>{playerToReset}</strong>?
                        </p>
                        <p className="passcode-warning">
                            This will set their balance and winnings to zero, deactivate their session, and delete their passcode. This action cannot be undone.
                        </p>
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmResetPlayer} className="bet-btn reject-btn">Confirm Reset</button>
                            <button onClick={handleCancelReset} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
            {playerToForfeit && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Confirm Forfeiture</h2>
                        <p>
                            Are you sure you want to forfeit the winnings of <strong>{playerToForfeit}</strong>?
                        </p>
                        <p className="passcode-warning">
                            This will set their Total Winnings to zero. This action is irreversible.
                        </p>
                        <div className="modal-actions modal-actions-horizontal">
                            <button onClick={handleConfirmForfeitWinnings} className="bet-btn reject-btn">Forfeit Funds</button>
                            <button onClick={() => setPlayerToForfeit(null)} className="bet-btn modal-btn-cancel">Cancel</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );

    if (!currentPlayerId) {
        return (
            <div className="player-selection-container">
                {isUpdating && <div className="updating-overlay"><div className="loading-spinner"></div></div>}
                <img src="https://i.imgur.com/3ypxxUn.png" alt="Number Slots Logo" className="logo-image" />
                {agentModals}
                {passcodeModals}
                {rulesModal}
                <div className="jackpot-display-lobby">
                    <span>PROGRESSIVE JACKPOT</span>
                    <span className="jackpot-amount-lobby">₱{Math.floor(progressiveJackpot)}</span>
                </div>
                {lobbyMessage && <div className="lobby-message">{lobbyMessage}</div>}
                <h1>Select Your Player</h1>
                <div className="player-selection-grid">
                    {Object.values(playersState).map(player => (
                        <button
                            key={player.id}
                            className={`player-btn ${player.isActive ? 'active' : ''}`}
                            onClick={() => handlePlayerSelect(player.id)}
                            disabled={isUpdating}
                        >
                             <div className="player-btn-content">
                                <span className="player-btn-id">{player.id}</span>
                            </div>
                            <span className={`player-status ${player.isActive ? 'status-active' : 'status-available'}`}>
                                {player.isActive ? 'ACTIVE' : 'AVAILABLE'}
                            </span>
                        </button>
                    ))}
                </div>
                 <div className="agent-section">
                    <button onClick={() => setIsRulesModalOpen(true)} className="rules-btn">Read the Rules</button>
                    <button onClick={openAgentLoginModal} className="agent-btn">Agent Panel</button>
                </div>
            </div>
        )
    }

    return (
        <div className="game-container">
            {isUpdating && <div className="updating-overlay"><div className="loading-spinner"></div></div>}
            {featureModals}
            {rulesModal}
            {winningsModal}
            {withdrawalHistoryModal}
            {playerChatModal}
            {isAddFundsModalOpen && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h2>Add Funds via GCash</h2>
                        <div className="modal-info">
                          <p>1. Send payment to the GCash number below.</p>
                          <div className="number-container">
                              <span className="number-text">0916 151 7995</span>
                              <button onClick={handleCopy} className="copy-btn">{copyButtonText}</button>
                          </div>
                           <p>2. Enter the transaction reference number and confirm.</p>
                           <input
                                type="text" className="ref-input" placeholder="Enter reference no."
                                value={transactionRef} onChange={(e) => setTransactionRef(e.target.value)}
                                disabled={isVerifying || verificationMessage.includes('submitted')}
                            />
                        </div>
                        {verificationMessage && <div className="verification-message">{verificationMessage}</div>}
                        <div className="modal-actions">
                            <button onClick={handleConfirmPayment} className="bet-btn confirm-payment-btn" disabled={isVerifying || verificationMessage.includes('submitted')}>
                                {isVerifying ? 'Verifying...' : 'Confirm Payment'}
                            </button>
                            <button onClick={() => setIsAddFundsModalOpen(false)} className="bet-btn modal-btn-cancel">Close</button>
                        </div>
                    </div>
                </div>
            )}
            
            {agentModals}

            <div className="game-header">
                <h1>Number Slots</h1>
                <div className="player-info">
                   Playing as: <strong>{currentPlayerId}</strong>
                </div>
            </div>

            <div className="jackpot-display">
                <span>PROGRESSIVE JACKPOT</span>
                <span className="jackpot-amount">₱{Math.floor(progressiveJackpot)}</span>
            </div>
            
            <div className="info-display">
                <div className={`info-box ${shakeBalance ? 'shake' : ''}`}>
                    <span>Balance</span>
                    <div className="balance-box">
                       <span>₱{Math.floor(balance)}</span>
                       <button onClick={openAddFundsModal} className="add-funds-btn" aria-label="Add funds">+</button>
                    </div>
                </div>
                <div className="info-box">
                    <span>Total Winnings</span>
                     <div className="winnings-box">
                        {pendingWithdrawalAmount > 0 ? (
                             <span className="winnings-status-message">Agent is processing your withdrawal request.</span>
                        ) : (
                             <span className="total-winnings-amount">₱{Math.floor(totalWinnings)}</span>
                        )}
                        <button
                            onClick={openWinningsFlow}
                            className="manage-winnings-btn"
                            disabled={totalWinnings <= 0 && pendingWithdrawalAmount <= 0}
                            aria-label="Withdraw Winnings"
                        >
                            Withdraw
                        </button>
                    </div>
                </div>
                <div className="info-box">
                    <span>Bet</span>
                    <span className="bet-amount">₱{currentBet || 0}</span>
                </div>
                <div className="info-box">
                    <span>Last Win</span>
                    <span className="last-win-amount">₱{Math.floor(lastWin)}</span>
                </div>
            </div>
            
            <div className="slot-grid" aria-label="Slot machine grid">
                {grid.map((row, r_idx) =>
                    row.map((symbol, c_idx) => (
                        <div key={`${r_idx}-${c_idx}`} className={`slot-cell ${spinning ? 'spinning' : ''} ${isWinningCell(r_idx, c_idx) ? 'win' : ''}`}
                             aria-label={`Slot at row ${r_idx + 1}, column ${c_idx + 1} is ${symbol}`}>
                            {symbol}
                        </div>
                    ))
                )}
            </div>

            {balance === 0 && totalWinnings > 0 && !spinning && lastWin === 0 ? (
                <div className="message-display use-winnings-prompt">
                    <span>Your balance is empty.</span>
                    <button onClick={handleUseWinnings} className="use-winnings-btn">
                        Use ₱{Math.floor(totalWinnings)} from Winnings to Play
                    </button>
                </div>
            ) : (
                <div className={getMessageClassName()} role="alert">
                    {message}
                </div>
            )}

            <div className="controls">
                <p className="bet-label">Select Bet</p>
                <div className="bet-controls" aria-label="Betting controls">
                    {[5, 10, 20, 50, 100].map((amount) => (
                        <button
                            key={amount}
                            onClick={() => handleBetSelect(amount)}
                            className={`bet-btn ${currentBet === amount ? 'active' : ''}`}
                            disabled={spinning || lastWin > 0 || balance < amount}
                        >
                            {amount}
                        </button>
                    ))}
                    <button 
                        onClick={handleMaxBet} 
                        className="bet-btn max-bet-btn" 
                        disabled={spinning || lastWin > 0 || balance === 0}
                    >
                        MAX
                    </button>
                </div>
                <div className="action-buttons">
                    {lastWin > 0 && !isGambleModalOpen && (
                        <>
                            {winCelebration !== 'jackpot' && (
                               <button onClick={handleGamble} className="gamble-btn-action">Gamble</button>
                            )}
                            <button onClick={handleCollect} className="collect-btn-action">Collect</button>
                        </>
                    )}
                    {(lastWin === 0 || isGambleModalOpen) && (
                         <button
                            onClick={handleSpin}
                            className="spin-btn"
                            disabled={spinning || !currentBet || currentBet <= 0 || balance < currentBet}
                            aria-label="Spin the slots"
                         >
                            SPIN
                        </button>
                    )}
                </div>
                 <div className="action-buttons footer-actions">
                     <button onClick={handleBackToLobby} className="back-btn">Back to Home</button>
                     <button onClick={openChatModal} className="chat-btn">
                        Chat with Agent
                        {currentPlayer?.hasUnreadAgentMessages && <span className="notification-dot"></span>}
                     </button>
                     <button onClick={() => setIsRulesModalOpen(true)} className="rules-btn">Rules</button>
                </div>
            </div>
            <div className="agent-section game-footer-agent">
                <button onClick={openAgentLoginModal} className="agent-btn">Agent Panel</button>
            </div>
        </div>
    );
};

// --- Helper Components for different app states ---

const SetupScreen = () => (
    <div className="setup-container">
        <div className="setup-box">
            <h1>Setup Required</h1>
            <p>To enable real-time synchronization, you need to connect the app to a <strong>jsonblob.com</strong> data store.</p>
            <ol>
                <li>Go to <a href="https://jsonblob.com" target="_blank" rel="noopener noreferrer">jsonblob.com</a>.</li>
                <li>Click the "Create" button. You don't need to add any content.</li>
                <li>Copy the unique ID from the URL. It's the long string of characters after <code>/api/jsonBlob/</code>.</li>
                <li>Open the <code>index.tsx</code> file in your editor.</li>
                <li>Find the <code>JSONBLOB_CONFIG</code> object at the top of the file.</li>
                <li>Paste your unique ID as the value for <code>blobId</code>, like this: <code>blobId: 'your-unique-id-here'</code>.</li>
            </ol>
            <p>Once you've added the ID, save the file and the app will reload automatically.</p>
        </div>
    </div>
);

const LoadingScreen = () => (
    <div className="loading-container">
        <div className="loading-spinner"></div>
        <p>Connecting to game server...</p>
    </div>
);

const ErrorScreen = ({ message }: { message: string }) => (
    <div className="error-container">
        <h2>An Error Occurred</h2>
        <p>{message}</p>
        <p>Please check your JSONBlob ID and network connection, then refresh the page.</p>
    </div>
);

const App = () => {
    if (!JSONBLOB_CONFIG.blobId) {
        return <SetupScreen />;
    }
    return <Game />;
};

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(<App />);
