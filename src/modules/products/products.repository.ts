export interface Product {
  id: string;
  name: string;
  price: number;
}

const DEFAULT_PRODUCTS: Product[] = [
  { id: "case-iphone-15", name: "Capinha iPhone 15", price: 7990 },
  { id: "case-galaxy-s24", name: "Capinha Galaxy S24", price: 6990 }
];

export class ProductsRepository {
  constructor(private readonly products: Product[] = DEFAULT_PRODUCTS) {}

  async findAll(): Promise<Product[]> {
    return this.products.map((product) => ({ ...product }));
  }

  exists(productId: string): boolean {
    return this.products.some((product) => product.id === productId);
  }
}
