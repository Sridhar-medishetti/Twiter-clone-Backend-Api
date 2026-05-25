const express = require('express')
const path = require('path')
const {open} = require('sqlite')
const sqlite3 = require('sqlite3')
const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')

const app = express()
app.use(express.json())

const dbPath = path.join(__dirname, 'twitterClone.db')
let db = null

const initializeDBAndServer = async () => {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    })
    app.listen(3000, () => {
      console.log('Server Running at http://localhost:3000/')
    })
  } catch (e) {
    console.log(`DB Error: ${e.message}`)
    process.exit(1)
  }
}
initializeDBAndServer()

const authenticateToken = (request, response, next) => {
  let jwtToken
  const authHeader = request.headers['authorization']
  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  }
  if (jwtToken === undefined) {
    response.status(401)
    response.send('Invalid JWT Token')
  } else {
    jwt.verify(jwtToken, 'SECRET_KEY', async (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.username = payload.username
        request.userId = payload.userId
        next()
      }
    })
  }
}

const checkFollowingTweet = async (userId, tweetId) => {
  const checkQuery = `
    SELECT 
      tweet_id 
    FROM 
      follower 
    INNER JOIN tweet ON follower.following_user_id = tweet.user_id
    WHERE 
      follower.follower_user_id = ${userId} AND tweet.tweet_id = ${tweetId};
  `
  const result = await db.get(checkQuery)
  return result !== undefined
}

app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body
  const selectUserQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(selectUserQuery)

  if (dbUser !== undefined) {
    response.status(400)
    response.send('User already exists')
  } else if (password.length < 6) {
    response.status(400)
    response.send('Password is too short')
  } else {
    const hashedPassword = await bcrypt.hash(password, 10)
    const createUserQuery = `
      INSERT INTO user (username, password, name, gender)
      VALUES ('${username}', '${hashedPassword}', '${name}', '${gender}');
    `
    await db.run(createUserQuery)
    response.status(200)
    response.send('User created successfully')
  }
})

app.post('/login/', async (request, response) => {
  const {username, password} = request.body
  const selectUserQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(selectUserQuery)

  if (dbUser === undefined) {
    response.status(400)
    response.send('Invalid user')
  } else {
    const isPasswordMatched = await bcrypt.compare(password, dbUser.password)
    if (isPasswordMatched === true) {
      const payload = {username: username, userId: dbUser.user_id}
      const jwtToken = jwt.sign(payload, 'SECRET_KEY')
      response.send({jwtToken})
    } else {
      response.status(400)
      response.send('Invalid password')
    }
  }
})

app.get('/user/tweets/feed/', authenticateToken, async (request, response) => {
  const {userId} = request
  const getFeedQuery = `
    SELECT 
      user.username, tweet.tweet, tweet.date_time AS dateTime
    FROM 
      follower
    INNER JOIN tweet ON follower.following_user_id = tweet.user_id
    INNER JOIN user ON tweet.user_id = user.user_id
    WHERE 
      follower.follower_user_id = ${userId}
    ORDER BY 
      tweet.date_time DESC
    LIMIT 4;
  `
  const feed = await db.all(getFeedQuery)
  response.send(feed)
})

app.get('/user/following/', authenticateToken, async (request, response) => {
  const {userId} = request
  const getFollowingQuery = `
    SELECT 
      user.name
    FROM 
      follower
    INNER JOIN user ON follower.following_user_id = user.user_id
    WHERE 
      follower.follower_user_id = ${userId};
  `
  const following = await db.all(getFollowingQuery)
  response.send(following)
})

app.get('/user/followers/', authenticateToken, async (request, response) => {
  const {userId} = request
  const getFollowersQuery = `
    SELECT 
      user.name
    FROM 
      follower
    INNER JOIN user ON follower.follower_user_id = user.user_id
    WHERE 
      follower.following_user_id = ${userId};
  `
  const followers = await db.all(getFollowersQuery)
  response.send(followers)
})

app.get('/tweets/:tweetId/', authenticateToken, async (request, response) => {
  const {userId} = request
  const {tweetId} = request.params
  const isFollowing = await checkFollowingTweet(userId, tweetId)

  if (!isFollowing) {
    response.status(401)
    response.send('Invalid Request')
  } else {
    const getTweetDetailsQuery = `
      SELECT 
        tweet.tweet,
        (SELECT COUNT() FROM like WHERE tweet_id = ${tweetId}) AS likes,
        (SELECT COUNT() FROM reply WHERE tweet_id = ${tweetId}) AS replies,
        tweet.date_time AS dateTime
      FROM 
        tweet
      WHERE 
        tweet.tweet_id = ${tweetId};
    `
    const tweetDetails = await db.get(getTweetDetailsQuery)
    response.send(tweetDetails)
  }
})

app.get(
  '/tweets/:tweetId/likes/',
  authenticateToken,
  async (request, response) => {
    const {userId} = request
    const {tweetId} = request.params
    const isFollowing = await checkFollowingTweet(userId, tweetId)

    if (!isFollowing) {
      response.status(401)
      response.send('Invalid Request')
    } else {
      const getLikesQuery = `
      SELECT 
        user.username
      FROM 
        like
      INNER JOIN user ON like.user_id = user.user_id
      WHERE 
        like.tweet_id = ${tweetId};
    `
      const likedUsers = await db.all(getLikesQuery)
      const usernamesList = likedUsers.map(eachUser => eachUser.username)
      response.send({likes: usernamesList})
    }
  },
)

app.get(
  '/tweets/:tweetId/replies/',
  authenticateToken,
  async (request, response) => {
    const {userId} = request
    const {tweetId} = request.params
    const isFollowing = await checkFollowingTweet(userId, tweetId)

    if (!isFollowing) {
      response.status(401)
      response.send('Invalid Request')
    } else {
      const getRepliesQuery = `
      SELECT 
        user.name, reply.reply
      FROM 
        reply
      INNER JOIN user ON reply.user_id = user.user_id
      WHERE 
        reply.tweet_id = ${tweetId};
    `
      const repliesList = await db.all(getRepliesQuery)
      response.send({replies: repliesList})
    }
  },
)

app.get('/user/tweets/', authenticateToken, async (request, response) => {
  const {userId} = request
  const getUserTweetsQuery = `
    SELECT 
      tweet.tweet,
      COUNT(DISTINCT like.like_id) AS likes,
      COUNT(DISTINCT reply.reply_id) AS replies,
      tweet.date_time AS dateTime
    FROM 
      tweet
    LEFT JOIN like ON tweet.tweet_id = like.tweet_id
    LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id
    WHERE 
      tweet.user_id = ${userId}
    GROUP BY 
      tweet.tweet_id;
  `
  const userTweets = await db.all(getUserTweetsQuery)
  response.send(userTweets)
})

app.post('/user/tweets/', authenticateToken, async (request, response) => {
  const {userId} = request
  const {tweet} = request.body
  const dateTime = new Date().toISOString().replace('T', ' ').substring(0, 19)

  const createTweetQuery = `
    INSERT INTO tweet (tweet, user_id, date_time)
    VALUES ('${tweet}', ${userId}, '${dateTime}');
  `
  await db.run(createTweetQuery)
  response.send('Created a Tweet')
})

app.delete(
  '/tweets/:tweetId/',
  authenticateToken,
  async (request, response) => {
    const {userId} = request
    const {tweetId} = request.params

    const getTweetQuery = `SELECT * FROM tweet WHERE tweet_id = ${tweetId} AND user_id = ${userId};`
    const tweet = await db.get(getTweetQuery)

    if (tweet === undefined) {
      response.status(401)
      response.send('Invalid Request')
    } else {
      const deleteTweetQuery = `DELETE FROM tweet WHERE tweet_id = ${tweetId};`
      await db.run(deleteTweetQuery)
      response.send('Tweet Removed')
    }
  },
)

module.exports = app
