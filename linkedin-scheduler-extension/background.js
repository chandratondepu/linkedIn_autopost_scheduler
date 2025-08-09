// WebSocket connection configuration
const WS_URL = 'ws://localhost:5000';
let ws = null;
let isReconnecting = false;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAY = 5000;
const BATCH_SIZE = 10; // Number of posts to process at once
const CHECK_INTERVAL = 60000; // Check every minute
const ENGAGEMENT_CHECK_INTERVAL = 300000; // 5 minutes in milliseconds

// Initialize extension functionality
async function initializeExtension() {
  console.log('Initializing extension...');
  try {
    // Initialize users from storage
    await initializeUsers();
    
    // Connect to WebSocket
    await initializeWebSocket();
    
    console.log('Extension initialized successfully');
  } catch (error) {
    console.error('Error initializing extension:', error);
  }
}

// Initialize WebSocket connection
async function initializeWebSocket() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    console.log('WebSocket already connected');
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    try {
      ws = new WebSocket(WS_URL);
      
      ws.onopen = () => {
        console.log('WebSocket connected');
        isReconnecting = false;
        reconnectAttempts = 0;
        resolve();
      };
      
      ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        resolve(); // Resolve instead of reject to prevent unhandled rejections
      };
      
      ws.onclose = () => {
        console.log('WebSocket closed');
        if (!isReconnecting && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          isReconnecting = true;
          setTimeout(() => {
            reconnectAttempts++;
            initializeWebSocket().catch(() => {
              // Ignore errors during reconnection
              return Promise.resolve();
            });
          }, RECONNECT_DELAY);
        }
      };
      
      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          console.log('Received WebSocket message:', message);
          
          switch (message.type) {
            case 'users_selected':
              handleUserSelection(message.selectedUsers);
              break;
            default:
              console.log('Unknown message type:', message.type);
          }
        } catch (error) {
          console.error('Error handling WebSocket message:', error);
        }
      };
    } catch (error) {
      console.error('Error creating WebSocket:', error);
      resolve(); // Resolve instead of reject to prevent unhandled rejections
    }
  });
}

// Initialize service worker persistence
chrome.runtime.onStartup.addListener(() => {
  console.log('Service worker starting up...');
  initializeExtension();
});

chrome.runtime.onInstalled.addListener((details) => {
  console.log('Service worker installed:', details.reason);
  initializeExtension();
});

// Ensure message listeners are always available
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('Background script received message:', message.type || message.action);
  
  // Handle messages immediately if they're critical
  if (message.type === 'users_found') {
    console.log('[Background.js] Received users_found message. Users:', message.users);
    (async () => {
      try {
        // Use centralized user management
        const result = await addUsers(message.users, 'linkedin');
        console.log('[Background.js] After addUsers, nonConnectedUsers in storage will be updated.');
        const { nonConnectedUsers } = await chrome.storage.local.get('nonConnectedUsers');
        console.log('[Background.js] nonConnectedUsers after merge:', nonConnectedUsers);
        sendResponse({ success: true, ...result });
      } catch (error) {
        console.error('[Background.js] Error handling users_found message:', error);
        sendResponse({ success: false, error: error.message });
      }
    })();
    return true; // Keep the message channel open
  }
  
  // Handle other messages
  (async () => {
    try {
      // Always send a response to prevent message channel from hanging
      const sendErrorResponse = (error) => {
        console.error('Error handling message:', error);
        sendResponse({ success: false, error: error.message });
      };

      // Handle different message types
      switch (message.type) {
        case 'users_selected':
          console.log('Users selected:', message.users);
          
          // Forward the message to the active tab's content script
          chrome.tabs.query({active: true, currentWindow: true}, (tabs) => {
            if (tabs[0]) {
              // Check if the tab exists and is accessible
              chrome.tabs.get(tabs[0].id, (tab) => {
                if (chrome.runtime.lastError) {
                  console.error('Tab not accessible:', chrome.runtime.lastError);
                  sendResponse({ success: false, error: 'Tab not accessible' });
                  return;
                }
                
                chrome.tabs.sendMessage(tabs[0].id, {
                  type: 'start_connection_flow',
                  users: message.users
                }, (response) => {
                  if (chrome.runtime.lastError) {
                    console.log('Error sending message to content script:', chrome.runtime.lastError);
                    sendResponse({ success: false, error: chrome.runtime.lastError.message });
                  } else {
                    console.log('Content script response:', response);
                    sendResponse(response);
                  }
                });
              });
            } else {
              console.error('No active tab found');
              sendResponse({ success: false, error: 'No active tab found' });
            }
          });
          break;

        case 'save_profile_url':
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: 'save_profile_url',
              profileUrl: message.profileUrl
            }));
            
            // Set up one-time message handler for the response
            const messageHandler = (event) => {
              const response = JSON.parse(event.data);
              if (response.type === 'profile_url_saved') {
                ws.removeEventListener('message', messageHandler);
                sendResponse({ success: true });
              } else if (response.type === 'error') {
                ws.removeEventListener('message', messageHandler);
                sendResponse({ success: false, error: response.message });
              }
            };
            
            ws.addEventListener('message', messageHandler);
            break;
          } else {
            sendResponse({ success: false, error: 'WebSocket not connected' });
          }
          break;

        case 'get_profile_url':
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: 'get_profile_url'
            }));
            
            // Set up one-time message handler for the response
            const messageHandler = (event) => {
              const response = JSON.parse(event.data);
              if (response.type === 'profile_url_retrieved') {
                ws.removeEventListener('message', messageHandler);
                sendResponse({ 
                  success: true, 
                  profileUrl: response.profileUrl,
                  savedAt: response.savedAt
                });
              } else if (response.type === 'error') {
                ws.removeEventListener('message', messageHandler);
                sendResponse({ success: false, error: response.message });
              }
            };
            
            ws.addEventListener('message', messageHandler);
            break;
          } else {
            sendResponse({ success: false, error: 'WebSocket not connected' });
          }
          break;

        case 'start_post_scheduling':
          handlePostScheduling()
            .then(() => sendResponse({ success: true }))
            .catch(error => sendResponse({ success: false, error: error.message }));
          break;

        case 'add_manual_user':
          console.log('[MANUAL-USER-BG] Received add_manual_user message:', message.user);
          try {
            const result = await addUsers([message.user], 'manual');
            sendResponse({ success: true, ...result });
          } catch (error) {
            console.error('[MANUAL-USER-BG] Error handling add_manual_user message:', error);
            sendResponse({ success: false, error: error.message });
          }
          break;

        case 'add_excel_users':
          console.log('Background script received add_excel_users message with users:', message.users);
          try {
            const result = await addUsers(message.users, 'excel');
            sendResponse({ success: true, ...result });
          } catch (error) {
            console.error('Error handling add_excel_users message:', error);
            sendResponse({ success: false, error: error.message });
          }
          break;

        case 'get_all_users':
          console.log('Background script received get_all_users request');
          try {
            getUsersNotInDbForPopup().then(users => {
              sendResponse({ success: true, users });
            });
          } catch (error) {
            console.error('Error handling get_all_users message:', error);
            sendResponse({ success: false, error: error.message });
          }
          break;

        case 'close_current_tab':
          if (sender.tab && sender.tab.id) {
            chrome.tabs.remove(sender.tab.id);
            sendResponse({ success: true });
          } else {
            sendResponse({ success: false, error: 'No sender tab found' });
          }
          break;

        case 'merge_extracted_users':
          if (message.users && Array.isArray(message.users)) {
            try {
              // Use addUsers for consistent merging
              const result = await addUsers(message.users, 'linkedin');
              // Clear extractionUsers from storage
              await chrome.storage.local.remove('extractionUsers');
              sendResponse({ success: true, ...result });
            } catch (error) {
              sendResponse({ success: false, error: error.message });
            }
            return true;
          }
          break;

        default:
          console.log('Unknown message type:', message.type);
          sendResponse({ success: false, error: 'Unknown message type' });
      }
    } catch (error) {
      if (typeof sendErrorResponse === 'function') {
        sendErrorResponse(error);
      } else {
        console.error('Error in message handler:', error);
        sendResponse({ success: false, error: error.message });
      }
    }
  })();
  return true; // CRITICAL: Keep the message port open for async sendResponse
}); 

// Listen for messages from popup.js to save selected users to the database
chrome.runtime.onMessage.addListener(async (message, sender, sendResponse) => {
  if (message.type === 'save_selected_users_to_db' && Array.isArray(message.users)) {
    console.log('[DB SAVE] Received save_selected_users_to_db message with', message.users.length, 'users');
    try {
      // Ensure WebSocket connection
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        console.log('[DB SAVE] WebSocket not open, initializing...');
        await initializeWebSocket();
      }
      // Save each user to the database
      for (const user of message.users) {
        if (ws && ws.readyState === WebSocket.OPEN) {
          console.log('[DB SAVE] Sending user to DB:', user.profileUrl, user.name);
          ws.send(JSON.stringify({ type: 'save_profile', ...user }));
        } else {
          console.error('[DB SAVE] WebSocket not open for user:', user.profileUrl);
        }
      }
      console.log('[DB SAVE] Sent', message.users.length, 'selected users to DB via WebSocket');
      if (sendResponse) sendResponse({ success: true });
    } catch (err) {
      console.error('[DB SAVE] Error saving selected users to DB:', err);
      if (sendResponse) sendResponse({ success: false, error: err.message });
    }
  }
});

// Centralized User Management Functions
let allUsers = []; // Central user storage in background

// Initialize users from storage on startup
async function initializeUsers() {
  try {
    const result = await chrome.storage.local.get(['nonConnectedUsers']);
    allUsers = result.nonConnectedUsers || [];
    console.log('Background: Initialized with', allUsers.length, 'users from storage');
  } catch (error) {
    console.error('Background: Error initializing users:', error);
    allUsers = [];
  }
}

// Add new users (manual, Excel, or LinkedIn)
async function addUsers(newUsers, source = 'unknown') {
  // Always merge with latest from storage
  const result = await chrome.storage.local.get(['nonConnectedUsers']);
  allUsers = result.nonConnectedUsers || [];
  // Create a map of existing users by profileUrl for quick lookup
  const existingUsersMap = new Map();
  allUsers.forEach(user => {
    const profileUrl = user.profileUrl || user.id;
    if (profileUrl) {
      existingUsersMap.set(profileUrl, user);
    }
  });
  // Add new users, but don't overwrite existing ones
  let addedCount = 0;
  newUsers.forEach(newUser => {
    const profileUrl = newUser.profileUrl || newUser.id;
    if (profileUrl && !existingUsersMap.has(profileUrl)) {
      // Set the source property for reliable filtering
      newUser.source = source;
      existingUsersMap.set(profileUrl, newUser);
      addedCount++;
    }
  });
  // Convert map back to array
  allUsers = Array.from(existingUsersMap.values());
  // Save to storage
  await chrome.storage.local.set({ 
    nonConnectedUsers: allUsers,
    lastUserUpdate: new Date().toISOString()
  });
  // Notify popup if it's open
  try {
    await chrome.runtime.sendMessage({
      type: 'users_updated',
      users: allUsers,
      addedCount: addedCount,
      totalCount: allUsers.length,
      source: source
    });
  } catch (e) {
    // Ignore if popup not open
  }
  return { addedCount, totalCount: allUsers.length };
}

// Get all users
async function getAllUsers() {
  return allUsers;
}

// Initialize users when background script starts
initializeUsers();

// Extract the post scheduling logic into a reusable function
async function handlePostScheduling() {
  try {
    // Get all posts that need scheduling
    const storage = await chrome.storage.local.get(['scheduledPosts']);
    const posts = storage.scheduledPosts || [];
    const postsToSchedule = posts.filter(post => post.status === 'scheduled');

    if (postsToSchedule.length === 0) {
      chrome.notifications.create('no_posts', {
        type: 'basic',
        title: 'No Posts to Schedule',
        message: 'There are no posts that need scheduling at this time.',
        iconUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        silent: false
      });
      return;
    }

    // Open LinkedIn to get permission and schedule posts
    const tab = await chrome.tabs.create({ url: 'https://www.linkedin.com/feed/' });
    
    // Wait for page to load and LinkedIn elements
    await waitForPageLoad(tab.id);
    await waitForElement(tab.id, [
      'button[aria-label="Start a post"]',
      'button[aria-label="Create a post"]',
      '.share-box-feed-entry__wrapper',
      '.feed-shared-update-v2'
    ]);

    // Update permission state
    await chrome.storage.local.set({ 
      hasPermission: true,
      connectionStatus: {
        connected: true,
        message: 'Connected to server, LinkedIn permission granted'
      }
    });

    // Show permission granted notification
    chrome.notifications.create('permission_granted', {
      type: 'basic',
      title: 'Permission Granted',
      message: 'Starting to schedule posts...',
      iconUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      silent: false
    });

    // Schedule posts one by one
    let successCount = 0;
    let errorCount = 0;

    for (const post of postsToSchedule) {
      try {
        // Wait for post creation button
        await waitForElement(tab.id, '#ember36');
        
        // Create the post
        const result = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          function: createLinkedInPost,
          args: [post]
        });

        if (result[0].result.success) {
          // Update post status
          const index = postQueue.findIndex(p => p._id === post._id);
          if (index !== -1) {
            postQueue[index].status = 'completed';
            postQueue[index].postUrl = result[0].result.postUrl;
          }

          // Update server
          ws.send(JSON.stringify({
            type: 'post_status',
            postId: post._id,
            status: 'completed',
            postUrl: result[0].result.postUrl
          }));

          successCount++;
        } else {
          errorCount++;
        }
      } catch (error) {
        errorCount++;
        console.error('Error scheduling post:', post._id, error);
      }
    }

    // Show completion notification
    chrome.notifications.create('scheduling_complete', {
      type: 'basic',
      title: 'Post Scheduling Complete',
      message: `Successfully scheduled ${successCount} posts. ${errorCount > 0 ? `${errorCount} posts failed.` : ''}`,
      iconUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      silent: false
    });

    // Close the tab after delay
    setTimeout(() => chrome.tabs.remove(tab.id), 5000);

  } catch (error) {
    console.error('Error handling post scheduling:', error);
    chrome.notifications.create('permission_error', {
      type: 'basic',
      title: 'Error',
      message: error.message || 'An error occurred while scheduling posts. Please try again.',
      iconUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      silent: false
    });
    throw error;
  }
} 

// Add helper to filter users not in DB for popup
async function getUsersNotInDbForPopup() {
  const result = await chrome.storage.local.get(['nonConnectedUsers']);
  allUsers = result.nonConnectedUsers || [];
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    // fallback: return all users if no WebSocket
    return allUsers;
  }
  // Separate users by source
  const extractedUsers = allUsers.filter(u => u.source === 'linkedin');
  const manualExcelUsers = allUsers.filter(u => u.source !== 'linkedin');
  const profileUrls = manualExcelUsers.map(u => u.profileUrl).filter(Boolean);
  if (profileUrls.length === 0) return [...extractedUsers];
  // Send batch check for manual/Excel users only
  return new Promise((resolve) => {
    function handler(event) {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'profiles_status_batch') {
          ws.removeEventListener('message', handler);
          // Only return manual/Excel users not in DB
          const notInDb = msg.notExisting || [];
          const filteredManualExcel = manualExcelUsers.filter(u => notInDb.includes(u.profileUrl));
          resolve([...extractedUsers, ...filteredManualExcel]);
        } else if (msg.type === 'error') {
          ws.removeEventListener('message', handler);
          resolve([...extractedUsers, ...manualExcelUsers]); // fallback: show all
        }
      } catch (e) {
        ws.removeEventListener('message', handler);
        resolve([...extractedUsers, ...manualExcelUsers]); // fallback: show all
      }
    }
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ type: 'check_profiles_batch', profileUrls }));
  });
}

// Handle user selection from WebSocket
function handleUserSelection(selectedUsers) {
  console.log('Handling user selection from WebSocket:', selectedUsers);
  // This function can be implemented to handle user selection logic
  // For now, just log the selection
  return true;
}