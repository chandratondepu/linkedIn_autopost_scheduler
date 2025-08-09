Running version 1.2.2.
nvm

//nvm list is showing  that my laptop has 2 versions of node.  One is 22.15.0 and other 16.20.2 
//For this project we are using node 16.20.2
 nvm list
    22.15.0
  * 16.20.2 (Currently using 64-bit executable)

//use the command nvm use 16, so it will use the v16.20.2 node on the laptop.  Give the confirmation it asks.
nvm use 16
Now using node v16.20.2 (64-bit)

//Run npm install in the C:\Users\chand\OneDrive\Documents\workspace\code\linkedIn_autopost_scheduler
npm install

//After installing npm for the front end in the root directory.  cd to the backend directory and do the same
cd .\backend\
npm install

//To run the backend server, use the node server.js command in the backend directory
cd C:\Users\chand\OneDrive\Documents\workspace\code\linkedIn_autopost_scheduler\backend
node server.js

//When the above command is run, it should show this message.
Server running on port 5000
WebSocket server is running on ws://localhost:5000
MongoDB Connected: localhost
Database connection test: Found 0 posts in the database

//Load the extension next into the browser.
Go to chrome browser.  Load extension by selecting C:\Users\chand\OneDrive\Documents\workspace\code\linkedIn_autopost_scheduler\linkedin-scheduler-extension directory.
And make sure to pin it and it appears as "L" in the browser.

//I have mongodb installed already.  So use mongodb compass to create new connection.

//This is the URL where all my linkedin posts are.  I have to add this into the linkedin extension.
//The linkedin extension didn't work initially until backend node server.js backend server is running without errors.
//To fix it I have to remove extension from the browser and had to load it several times for it to work.
https://www.linkedin.com/in/chandra-tondepu-infogravity/recent-activity/all/
Go to the plugin, go to Engagement, put this url https://www.linkedin.com/in/chandra-tondepu-infogravity/recent-activity/all/ in the Linkedin Profile URL and click save.


C:\Program Files\MongoDB\Server\8.0\bin
.\mongod.exe --version
C:\Program Files\MongoDB\Server\8.0\bin> .\mongosh.exe
===Run these two commands [Only first time]=============
use linkedinpost
db.createUser({
  user: "linkedinpostun",
  pwd: "linkedinpostpwd",
  roles: [ { role: "readWrite", db: "linkedinpost" } ]
})
=========================================================
In the mongodb compass, you will see the blog-scheduler database in it.

Troubleshooting tips:
=====================
On browser F12 and console will show activity