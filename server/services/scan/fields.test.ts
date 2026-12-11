import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { ScannedField } from '#shared/scan.ts'

import { findRoutes } from './index.ts'
import type { SourceFile } from './types.ts'

/** `name: rule, rule` per field, nested fields under their parent's name. */
function rules(fields: ScannedField[] | undefined, prefix = ''): string[] {
    return (fields ?? []).flatMap((field) => {
        const parts = [
            field.required ? 'required' : 'optional',
            field.type,
            field.minLength !== undefined && `minLength ${field.minLength}`,
            field.maxLength !== undefined && `maxLength ${field.maxLength}`,
            field.min !== undefined && `min ${field.min}`,
            field.max !== undefined && `max ${field.max}`,
            field.format,
            field.enum && `enum ${field.enum.join('|')}`,
        ].filter(Boolean)

        return [
            `${prefix}${field.name}: ${parts.join(', ')}`,
            ...rules(field.fields, `${prefix}${field.name}.`),
        ]
    })
}

const bodyOf = (files: SourceFile[], method: string) =>
    rules(findRoutes(files).routes.find((route) => route.method === method)?.body)

test('nest: class-validator DTO, nested DTO, enum and PartialType', () => {
    const files = [
        {
            path: 'users.controller.ts',
            text: `@Controller('users')
export class UsersController {
    @Post()
    create(@Body() dto: CreateUserDto) {}

    @Patch(':id')
    update(@Param('id') id: string, @Body() dto: UpdateUserDto) {}
}`,
        },
        {
            path: 'users.dto.ts',
            text: `export enum Role { Admin = 'admin', User = 'user' }
export class AddressDto {
    @IsString() city: string
}
export class CreateUserDto {
    @IsString()
    @MinLength(3)
    @MaxLength(20)
    name: string

    @IsEmail()
    email: string

    @IsInt() @Min(18) @Max(120) @IsOptional()
    age?: number

    @IsEnum(Role)
    role: Role

    @ValidateNested() @Type(() => AddressDto)
    address: AddressDto
}
export class UpdateUserDto extends PartialType(CreateUserDto) {}`,
        },
    ]

    assert.deepEqual(bodyOf(files, 'POST'), [
        'name: required, string, minLength 3, maxLength 20',
        'email: required, string, email',
        'age: optional, integer, min 18, max 120',
        'role: required, string, enum admin|user',
        'address: required, object',
        'address.city: required, string',
    ])
    assert.equal(bodyOf(files, 'PATCH')[0], 'name: optional, string, minLength 3, maxLength 20')
})

test('express: zod schema named in the route and an inline Joi schema', () => {
    const files = [
        {
            path: 'routes.ts',
            text: `import { Router } from 'express'
import { z } from 'zod'
const createUser = z.object({
    name: z.string().min(2).max(50),
    tags: z.array(z.string()).optional(),
    age: z.number().int().nonnegative(),
    kind: z.enum(['a', 'b']),
})
const router = Router()
router.post('/users', validate(createUser), handler)
router.put('/users/:id', celebrate({ body: Joi.object({ email: Joi.string().email().required(), note: Joi.string().max(140) }) }), handler)`,
        },
    ]

    assert.deepEqual(bodyOf(files, 'POST'), [
        'name: required, string, minLength 2, maxLength 50',
        'tags: optional, array',
        'age: required, integer, min 0',
        'kind: required, string, enum a|b',
    ])
    assert.deepEqual(bodyOf(files, 'PUT'), [
        'email: required, string, email',
        'note: optional, string, maxLength 140',
    ])
})

test('spring: bean validation on a class and a record', () => {
    const files = [
        {
            path: 'src/main/java/UserController.java',
            text: `@RestController
@RequestMapping("/users")
public class UserController {
    @PostMapping
    public User create(@Valid @RequestBody CreateUser body) {}
    @PutMapping("/{id}")
    public User update(@PathVariable Long id, @RequestBody @Valid Rename body) {}
}`,
        },
        {
            path: 'src/main/java/CreateUser.java',
            text: `public class CreateUser {
    @NotBlank @Size(min = 3, max = 20)
    private String name;
    @Email private String email;
    @Min(1) @Max(10) private int level;
    private List<String> tags;
}`,
        },
        {
            path: 'src/main/java/Rename.java',
            text: `public record Rename(@NotNull @Size(max = 40) String name, Integer order) {}`,
        },
    ]

    assert.deepEqual(bodyOf(files, 'POST'), [
        'name: required, string, minLength 3, maxLength 20',
        'email: optional, string, email',
        'level: required, integer, min 1, max 10',
        'tags: optional, array',
    ])
    assert.deepEqual(bodyOf(files, 'PUT'), [
        'name: required, string, maxLength 40',
        'order: optional, integer',
    ])
})

test('go: gin binding tags through the handler', () => {
    const files = [
        {
            path: 'main.go',
            text: `package main
import "github.com/gin-gonic/gin"
func main() {
    r := gin.Default()
    r.POST("/users", auth, h.CreateUser)
}`,
        },
        {
            path: 'handler.go',
            text: `package main
type CreateUserRequest struct {
    Name   string \`json:"name" binding:"required,min=3,max=20"\`
    Email  string \`json:"email" binding:"required,email"\`
    Age    int    \`json:"age" binding:"gte=0,lte=130"\`
    Role   string \`json:"role" binding:"oneof=admin user"\`
    Secret string \`json:"-"\`
}
func (h *Handler) CreateUser(c *gin.Context) {
    var req CreateUserRequest
    if err := c.ShouldBindJSON(&req); err != nil { return }
}`,
        },
    ]

    assert.deepEqual(bodyOf(files, 'POST'), [
        'name: required, string, minLength 3, maxLength 20',
        'email: required, string, email',
        'age: optional, integer, min 0, max 130',
        'role: optional, string, enum admin|user',
    ])
})

test('rust: axum Json<T> with validator and Option', () => {
    const files = [
        {
            path: 'src/main.rs',
            text: `use axum::{routing::post, Router, Json};
fn app() -> Router { Router::new().route("/users", post(create_user)) }
async fn create_user(Json(body): Json<CreateUser>) {}`,
        },
        {
            path: 'src/models.rs',
            text: `#[derive(Deserialize, Validate)]
pub struct CreateUser {
    #[validate(length(min = 1, max = 20))]
    pub name: String,
    #[validate(email)]
    pub email: String,
    #[validate(range(min = 18, max = 150))]
    pub age: Option<u8>,
    #[serde(rename = "isAdmin")]
    pub is_admin: bool,
}`,
        },
    ]

    assert.deepEqual(bodyOf(files, 'POST'), [
        'name: required, string, minLength 1, maxLength 20',
        'email: required, string, email',
        'age: optional, integer, min 18, max 150',
        'isAdmin: required, boolean',
    ])
})
