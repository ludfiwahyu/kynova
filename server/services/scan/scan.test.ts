import assert from 'node:assert/strict'
import { test } from 'node:test'

import { findRoutes } from './index.ts'
import type { SourceFile } from './types.ts'

const listed = (files: SourceFile[]) =>
    findRoutes(files).routes.map((route) => `${route.method} ${route.path}`)

test('express: routes, chained route(), and prefixes mounted across files', () => {
    const files = [
        {
            path: 'src/app.ts',
            text: `import express from 'express'
import routes from './routes'
const app = express()
app.use('/api/v1', routes)
app.get('/health', (req, res) => res.send('ok'))`,
        },
        {
            path: 'src/routes/index.ts',
            text: `import { Router } from 'express'
import users from './users'
const router = Router()
router.use('/users', users)
export default router`,
        },
        {
            path: 'src/routes/users.ts',
            text: `import { Router } from 'express'
const router = Router()
// router.get('/commented', h)
router.get('/', list)
router.get('/:id(\\\\d+)', one)
router.route('/:id/posts').get(a).post(b)
export default router`,
        },
    ]

    assert.deepEqual(listed(files), [
        'GET /api/v1/users',
        'GET /api/v1/users/:id',
        'GET /api/v1/users/:id/posts',
        'POST /api/v1/users/:id/posts',
        'GET /health',
    ])
})

test('node: http clients and non-path strings are not routes', () => {
    const files = [
        {
            path: 'src/client.ts',
            text: `import axios from 'axios'
axios.get('/users')
const map = new Map()
map.get('key')
api.get('/other')`,
        },
    ]

    assert.deepEqual(listed(files), [])
})

test('fastify: register with a prefix', () => {
    const files = [
        {
            path: 'server.js',
            text: `const fastify = require('fastify')()
fastify.register(require('./users'), { prefix: '/users' })`,
        },
        {
            path: 'users.js',
            text: `module.exports = async function (fastify) {
    fastify.post('/', create)
    fastify.delete('/:id', remove)
}`,
        },
    ]

    assert.deepEqual(listed(files), ['POST /users', 'DELETE /users/:id'])
})

test('nest: controller prefix, methods and global prefix', () => {
    const files = [
        {
            path: 'main.ts',
            text: `app.setGlobalPrefix('api')`,
        },
        {
            path: 'users.controller.ts',
            text: `@Controller('users')
export class UsersController {
    @Get()
    all() {}
    @Get(':id')
    one() {}
    @Post()
    create() {}
}
@Controller({ path: 'teams' })
export class TeamsController {
    @Delete(':id')
    remove() {}
}`,
        },
    ]

    assert.deepEqual(listed(files), [
        'DELETE /api/teams/:id',
        'GET /api/users',
        'POST /api/users',
        'GET /api/users/:id',
    ])
})

test('spring: class prefix, value forms, RequestMethod and context path', () => {
    const files = [
        {
            path: 'src/main/resources/application.properties',
            text: 'server.servlet.context-path=/shop\n',
        },
        {
            path: 'src/main/java/UserController.java',
            text: `@RestController
@RequestMapping("/api/users")
public class UserController {
    @GetMapping
    public List<User> all() {}
    @GetMapping("/{id}")
    public User one(@PathVariable Long id) {}
    @PostMapping(value = "/new")
    public User create(@RequestBody User user) {}
    @RequestMapping(value = "/{id}", method = RequestMethod.DELETE)
    public void remove() {}
}`,
        },
    ]

    assert.deepEqual(listed(files), [
        'GET /shop/api/users',
        'DELETE /shop/api/users/:id',
        'GET /shop/api/users/:id',
        'POST /shop/api/users/new',
    ])
})

test('go: gin groups, chi Route, gorilla Methods, net/http patterns', () => {
    const files = [
        {
            path: 'main.go',
            text: `package main
import "github.com/gin-gonic/gin"
func main() {
    r := gin.Default()
    v1 := r.Group("/v1")
    v1.GET("/users", list)
    users := v1.Group("/users")
    users.POST("/:id/follow", follow)
    r.GET("/ping", ping)
}`,
        },
        {
            path: 'chi.go',
            text: `package main
import "github.com/go-chi/chi/v5"
func routes(r chi.Router) {
    r.Route("/articles", func(r chi.Router) {
        r.Get("/", list)
        r.Post("/{id}/publish", publish)
    })
}`,
        },
        {
            path: 'std.go',
            text: `package main
import "net/http"
func main() {
    mux := http.NewServeMux()
    mux.HandleFunc("POST /orders", create)
    http.HandleFunc("/status", status)
}`,
        },
        {
            path: 'gorilla.go',
            text: `package main
import "github.com/gorilla/mux"
func main() {
    r := mux.NewRouter()
    api := r.PathPrefix("/api").Subrouter()
    api.HandleFunc("/items/{id}", item).Methods("PUT")
}`,
        },
    ]

    assert.deepEqual(listed(files), [
        'PUT /api/items/:id',
        'GET /articles',
        'POST /articles/:id/publish',
        'POST /orders',
        'GET /ping',
        'GET /status',
        'GET /v1/users',
        'POST /v1/users/:id/follow',
    ])
})

test('rust: axum nest, actix scope with attributes, rocket mount', () => {
    const files = [
        {
            path: 'axum.rs',
            text: `use axum::{routing::{get, post}, Router};
fn users() -> Router {
    Router::new()
        .route("/", get(list).post(create))
        .route("/:id", get(one))
}
fn app() -> Router {
    Router::new().nest("/api", Router::new().nest("/users", users()))
}`,
        },
        {
            path: 'actix.rs',
            text: `use actix_web::{get, post, web};
#[get("/ping")]
async fn ping() {}
#[post("/items/{id}")]
async fn item() {}
fn config(cfg: &mut web::ServiceConfig) {
    cfg.service(web::scope("/v2").service(item));
    cfg.service(ping);
}`,
        },
        {
            path: 'rocket.rs',
            text: `use rocket::*;
#[get("/hello/<name>")]
fn hello(name: &str) {}
fn rocket() { rocket::build().mount("/greet", routes![hello]); }`,
        },
    ]

    assert.deepEqual(listed(files), [
        'GET /api/users',
        'POST /api/users',
        'GET /api/users/:id',
        'GET /greet/hello/:name',
        'GET /ping',
        'POST /v2/items/:id',
    ])
})
