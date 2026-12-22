import type { CredenzaSDK } from '@packages/core/src/main'
import { SuiGrpcClient } from '@mysten/sui/grpc'
import { Transaction } from '@mysten/sui/transactions'
import { SUI_GQL_URLS, SUI_NETWORK, SUI_RPC_URLS } from './main.constants'
import type { TSuiNetwork } from './main.types'
import { SDK_EVENT } from '@packages/core/src/lib/events/events.constants'
import { getSuiAddressHttp } from './lib/http-requests'
import { defaultSignSuiBlockData, defaultSignSuiPersonalMessage } from './lib/helpers'
import { SuiGraphQLClient } from '@mysten/sui/graphql'

export class SuiExtension {
  static SUI_NETWORK = SUI_NETWORK
  public name = 'sui' as const

  private sdk: CredenzaSDK
  private client: SuiGrpcClient
  private gqlClient: SuiGraphQLClient
  private suiAddress: string | undefined
  private currentSuiNetwork: TSuiNetwork

  constructor({ suiNetwork = SUI_NETWORK.MAINNET }: { suiNetwork?: TSuiNetwork }) {
    this.switchNetwork(suiNetwork)
  }

  public async _initialize(sdk: CredenzaSDK) {
    this.sdk = sdk

    this.sdk.on(SDK_EVENT.LOGOUT, () => {
      this.suiAddress = undefined
    })
  }

  private _assureLogin() {
    const accessToken = this.sdk.getAccessToken()
    if (!accessToken) throw new Error('User is not logged in')
    return accessToken
  }

  public switchNetwork(suiNetwork: TSuiNetwork): { client: SuiGrpcClient; network: TSuiNetwork } {
    if (this.client && this.currentSuiNetwork === suiNetwork) throw new Error(`Already on sui ${suiNetwork}`)

    this.client = new SuiGrpcClient({ baseUrl: SUI_RPC_URLS[suiNetwork], network: suiNetwork })
    this.gqlClient = new SuiGraphQLClient({
      url: SUI_GQL_URLS[suiNetwork],
      network: suiNetwork,
    })
    this.currentSuiNetwork = suiNetwork
    this.suiAddress = undefined

    return { client: this.getSuiClient(), network: this.getNetworkName() }
  }

  public getSuiGqlClient(): SuiGraphQLClient {
    return this.gqlClient
  }

  public getSuiClient(): SuiGrpcClient {
    return this.client
  }

  public getNetworkName(): TSuiNetwork {
    return this.currentSuiNetwork
  }

  public async getAddress(): Promise<string> {
    this._assureLogin()
    if (!this.suiAddress) {
      const { address } = await getSuiAddressHttp(this.sdk)
      this.suiAddress = address
    }
    return this.suiAddress as string
  }

  public async signPersonalMessage(message: string): Promise<{ signature: string; bytes: string }> {
    this._assureLogin()
    return defaultSignSuiPersonalMessage({ message, sdk: this.sdk })
  }

  public async signTransactionBlock(txb: Transaction): Promise<{ signature: string; transactionBlock: Uint8Array }> {
    this._assureLogin()
    txb.setSenderIfNotSet(await this.getAddress())

    const { signature, transactionBlock } = await defaultSignSuiBlockData({
      txb,
      client: this.client,
      sdk: this.sdk,
    })
    return { signature, transactionBlock }
  }

  public async signAndExecuteTransactionBlock(txb: Transaction) {
    const { signature, transactionBlock } = await this.signTransactionBlock(txb)
    return await this.client.executeTransaction({
      transaction: transactionBlock,
      signatures: [signature],
      include: { effects: true },
    })
  }
}
